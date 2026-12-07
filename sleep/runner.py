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

Waiting uses the wall clock in short steps, so a stretch of system sleep can't push it late.
caffeinate -i -w <this pid> keeps the Mac from idle-sleeping while this runs.
"""
import os
import subprocess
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
    set sound volume to 25
    play track (item 1 of argv)
  end tell
end run""", uri)
    end = time.time() + RING_SECS
    for v in range(30, 81, 5):   # rise gently over about two minutes
        time.sleep(10)
        set_spotify_volume(v)
    wait_until(end)
    osa('if application "Spotify" is running then tell application "Spotify" to pause')


def ring_sound():
    end = time.time() + RING_SECS
    while time.time() < end:
        r = subprocess.run(["afplay", ALARM_SOUND]).returncode
        if r != 0:
            subprocess.run(["afplay", ALARM_SOUND_FALLBACK])
        time.sleep(0.6)


def loud(volume):
    osa("on run argv\nset volume without output muted\nset volume output volume (item 1 of argv as integer)\nend run", int(volume))
    ddc.set_volume(volume)


def alarm(at, uri, volume, ring=None):
    ring = ring or ((lambda: ring_spotify(uri)) if uri and uri != "-" else ring_sound)
    wait_until(at)
    loud(volume)
    ring()
    give_up = time.time() + REPEAT_FOR
    while time.time() + REPEAT_GAP <= give_up:
        wait_until(time.time() + REPEAT_GAP)
        loud(volume)
        ring()


if __name__ == "__main__":
    kind = sys.argv[1]
    if kind == "timer":
        timer(float(sys.argv[2]), sys.argv[3] == "1")
    elif kind == "alarm":
        alarm(float(sys.argv[2]), sys.argv[3], int(sys.argv[4]))
