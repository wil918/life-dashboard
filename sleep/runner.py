"""Background jobs for sleep mode, started by sleepsvc.py as detached processes.

  runner.py timer <end-epoch> <fade 1|0>
      waits until the end time, lowers Spotify's volume over the last minute (if fade),
      pauses Spotify and puts its volume back.
  runner.py alarm <epoch> <spotify-uri or -> <volume 0-100>
      waits until the alarm time, unmutes the Mac and sets its volume, sets an external
      monitor's speakers too (DDC, see ddc.py), then plays the wake playlist in Spotify at
      full volume or loops a system sound for RING_SECS. The volume is set again before
      every ring, in case it was turned down in between.
      If nobody presses Stop (which ends this process), it rings again every
      REPEAT_GAP seconds, for up to REPEAT_FOR seconds after the first ring ends.

      Optional extra args <ring-secs> <repeat 1|0> are used by the "Test alarm" button.

Waiting uses the wall clock in short steps, so a stretch of system sleep can't push it late.
caffeinate -i -w <this pid> keeps the Mac from idle-sleeping while this runs.

Two things learned from a missed alarm (2026-12-07): the display had gone to sleep, and an
external monitor in standby plays no sound through its speakers, so the alarm now wakes the
display and keeps it on while ringing. And several alarms used to ring over each other, one
pausing Spotify as the next began; now only one alarm rings at a time (RING_LOCK).
Each alarm writes what it did to alarm.log (GET /api/sleep/log).
"""
import os
import subprocess
import tempfile
import threading
import wave
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ddc  # noqa: E402  (external monitor speakers)

FADE_SECS = 60
ALARM_SOUND = "/System/Library/Sounds/Radar.aiff"
ALARM_SOUND_FALLBACK = "/System/Library/Sounds/Glass.aiff"
RING_SECS = 10 * 60
REPEAT_GAP = 5 * 60
REPEAT_FOR = 60 * 60
MONITOR_WAKE_SECS = 6   # a monitor coming out of standby needs a moment before it plays audio
PREWAKE_SECS = 45       # wake the display and start the keep-alive this long before the alarm
KEEPALIVE_EVERY = 20    # seconds between "user is active" nudges while ringing
DDC_EVERY = 60          # resend the monitor's unmute + volume this often
HERE = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(HERE, "alarm.log")
RING_LOCK = os.path.join(HERE, "ringing.pid")


def log(msg):
    try:
        lines = open(LOG).read().splitlines()[-300:] if os.path.exists(LOG) else []
        lines.append(time.strftime("%Y-%m-%d %H:%M:%S ") + f"[{os.getpid()}] " + msg)
        with open(LOG, "w") as f:
            f.write("\n".join(lines) + "\n")
    except OSError:
        pass


def _pid_alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def ringer_alive():
    try:
        with open(RING_LOCK) as f:
            other = int(f.read().strip() or 0)
    except (OSError, ValueError):
        return False
    return bool(other) and other != os.getpid() and _pid_alive(other)


def take_ring_lock():
    """True if this alarm may ring; False if another alarm is already ringing."""
    try:
        with open(RING_LOCK) as f:
            other = int(f.read().strip() or 0)
    except (OSError, ValueError):
        other = 0
    if other and other != os.getpid() and _pid_alive(other):
        return False
    with open(RING_LOCK, "w") as f:
        f.write(str(os.getpid()))
    return True


def wake_display():
    """Turn the display on (and so the monitor and its speakers) and keep it on while ringing."""
    quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        # -u declares user activity, which is what turns a sleeping display back on; it is
        # short-lived, so a second caffeinate holds the display on until this alarm ends
        subprocess.run(["caffeinate", "-u", "-t", "3"], timeout=10, **quiet)
        subprocess.Popen(["caffeinate", "-d", "-i", "-w", str(os.getpid())], **quiet)
    except (OSError, subprocess.SubprocessError) as err:
        log(f"could not wake the display: {err}")
    time.sleep(MONITOR_WAKE_SECS)


# ---------- keeping the monitor and its speakers awake ----------
# 2026-12-08: an alarm played to the monitor's speakers "for a second, then stopped" while
# Spotify kept reporting playing. The guess is the monitor dropping its audio around standby.
# So from shortly before the alarm until it is stopped: keep nudging the display awake,
# keep a silent audio stream going so the monitor's audio link stays up, and resend the
# monitor's unmute + volume over DDC every minute.
def _silence_file():
    path = os.path.join(tempfile.gettempdir(), "dashboard-silence.wav")
    if not os.path.exists(path):
        with wave.open(path, "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(44100)
            w.writeframes(b"\x00" * 4 * 44100 * 10)   # 10 s of digital silence
    return path


def keep_monitor_awake(volume, stop):
    """Runs in a thread until stop is set (or the process ends)."""
    quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        silence = _silence_file()
        player = None
        last_ddc = 0
        while not stop.is_set():
            subprocess.run(["caffeinate", "-u", "-t", "2"], timeout=10, **quiet)
            if player is None or player.poll() is not None:
                player = subprocess.Popen(["afplay", silence], **quiet)
            if time.time() - last_ddc >= DDC_EVERY:
                ddc.set_volume(volume)
                last_ddc = time.time()
            stop.wait(KEEPALIVE_EVERY)
        if player and player.poll() is None:
            player.terminate()
    except (OSError, subprocess.SubprocessError) as err:
        log(f"keep-alive stopped: {err}")


def osa(script, *args):
    try:
        r = subprocess.run(["osascript", "-e", script, *map(str, args)], capture_output=True, text=True, timeout=30)
        return r.stdout.strip()
    except Exception:
        return ""


def wait_until(t):
    while True:
        left = t - time.time()
        if left <= 0:
            return
        time.sleep(min(left, 15))


SPOTIFY_VOL = 'if application "Spotify" is running then tell application "Spotify" to set sound volume to (item 1 of argv as integer)'


def set_spotify_volume(v):
    osa("on run argv\n" + SPOTIFY_VOL + "\nend run", int(v))


def timer(end, fade):
    start_vol = None
    if fade and end - time.time() > FADE_SECS:
        wait_until(end - FADE_SECS)
        got = osa('if application "Spotify" is running then tell application "Spotify" to return sound volume')
        start_vol = int(got) if got.isdigit() else None
        if start_vol:
            steps = 20
            for i in range(1, steps + 1):
                wait_until(end - FADE_SECS + FADE_SECS * i / steps)
                set_spotify_volume(round(start_vol * (1 - i / steps)))
    wait_until(end)
    osa('if application "Spotify" is running then tell application "Spotify" to pause')
    if start_vol:
        time.sleep(1)
        set_spotify_volume(start_vol)


def ring_spotify(uri):
    osa("""on run argv
  if application "Spotify" is not running then
    do shell script "open -g -a Spotify"
    delay 4
  end if
  tell application "Spotify"
    set sound volume to 100
    play track (item 1 of argv)
  end tell
end run""", uri)
    end = time.time() + RING_SECS
    time.sleep(3)
    set_spotify_volume(100)   # Spotify can reset its volume as playback starts
    state = osa('tell application "Spotify" to return (player state as string) & " | " & (name of current track) & " | vol " & (sound volume as string)')
    log("spotify: " + (state or "no answer"))
    if not state.startswith("playing"):
        osa('tell application "Spotify" to play')
        set_spotify_volume(100)
        log("spotify was not playing, pressed play again")
    # Pausing or quitting Spotify doesn't silence the alarm: the alarm sound plays instead
    # until Spotify is playing again (or the sum is solved, which ends this process).
    warned = False
    while time.time() < end:
        if spotify_state() == "playing":
            warned = False
            time.sleep(3)
            continue
        if not warned:
            log("spotify paused or closed while ringing: playing the alarm sound")
            warned = True
        play_alarm_sound_once()
    osa('if application "Spotify" is running then tell application "Spotify" to pause')


def spotify_state():
    return osa('if application "Spotify" is running then tell application "Spotify" to return player state as string')


def play_alarm_sound_once():
    try:
        if subprocess.run(["afplay", ALARM_SOUND]).returncode != 0:
            subprocess.run(["afplay", ALARM_SOUND_FALLBACK])
    except OSError:
        time.sleep(2)
    time.sleep(0.3)


def ring_sound():
    log("ringing with " + ALARM_SOUND)
    end = time.time() + RING_SECS
    while time.time() < end:
        play_alarm_sound_once()


def loud(volume):
    osa("on run argv\nset volume without output muted\nset volume output volume (item 1 of argv as integer)\nend run", int(volume))
    n = ddc.set_volume(volume)
    log(f"volume {volume}: Mac set, {n} monitor(s) accepted DDC")


def alarm(at, uri, volume, ring=None, repeat=True):
    ring = ring or ((lambda: ring_spotify(uri)) if uri and uri != "-" else ring_sound)
    log(f"alarm set for {time.strftime('%Y-%m-%d %H:%M', time.localtime(at))}")
    stop = threading.Event()
    keepalive = None
    if at - time.time() > PREWAKE_SECS:
        wait_until(at - PREWAKE_SECS)
        if not ringer_alive():
            log("waking the display early and keeping the monitor's audio awake")
            wake_display()
            keepalive = threading.Thread(target=keep_monitor_awake, args=(volume, stop), daemon=True)
            keepalive.start()
    wait_until(at)
    late = time.time() - at
    log("alarm time" + (f", {late / 60:.0f} min late (the Mac was probably asleep)" if late > 90 else ""))
    if not take_ring_lock():
        stop.set()
        log("another alarm is already ringing; leaving it to that one")
        return
    if keepalive is None:
        threading.Thread(target=keep_monitor_awake, args=(volume, stop), daemon=True).start()
    try:
        wake_display()
        loud(volume)
        ring()
        give_up = time.time() + REPEAT_FOR
        while repeat and time.time() + REPEAT_GAP <= give_up:
            wait_until(time.time() + REPEAT_GAP)
            log("nobody pressed Stop, ringing again")
            wake_display()
            loud(volume)
            ring()
        log("done ringing")
    finally:
        stop.set()
        try:
            with open(RING_LOCK) as f:
                mine = f.read().strip() == str(os.getpid())
            if mine:
                os.remove(RING_LOCK)
        except OSError:
            pass


if __name__ == "__main__":
    kind = sys.argv[1]
    if kind == "timer":
        timer(float(sys.argv[2]), sys.argv[3] == "1")
    elif kind == "alarm":
        if len(sys.argv) > 5:
            RING_SECS = int(sys.argv[5])
        alarm(float(sys.argv[2]), sys.argv[3], int(sys.argv[4]), repeat=len(sys.argv) <= 6 or sys.argv[6] == "1")
