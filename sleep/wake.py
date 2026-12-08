"""Wake the Mac from sleep for an alarm, with `pmset schedule wake`.

caffeinate only stops *idle* sleep. If the Mac is put to sleep (Apple menu > Sleep, the lid,
a sleep shortcut), nothing runs until something wakes it, and only pmset can schedule that.
pmset needs root, so this uses `sudo -n` (never prompts) and works once the user has added a
one-time sudoers rule for pmset's schedule command (SETUP below). Without it, it does nothing
and the settings page says so.
"""
import subprocess
import time

PMSET = "/usr/bin/pmset"
SETUP = ('echo "$(whoami) ALL=(root) NOPASSWD: /usr/bin/pmset schedule *" | '
         'sudo tee /etc/sudoers.d/dashboard-wake >/dev/null && sudo chmod 440 /etc/sudoers.d/dashboard-wake')
LEAD_SECS = 60   # wake a minute early so the Mac is fully up when the alarm rings


def _run(argv):
    try:
        return subprocess.run(argv, capture_output=True, text=True, timeout=10).returncode
    except (OSError, subprocess.SubprocessError):
        return 1


def _stamp(epoch):
    return time.strftime("%m/%d/%y %H:%M:%S", time.localtime(epoch))


def ready():
    """True if pmset schedule can run through sudo without a password."""
    return _run(["sudo", "-n", "-l", PMSET, "schedule", "wake", _stamp(time.time() + 3600)]) == 0


def schedule(alarm_epoch):
    """Ask the Mac to wake shortly before the alarm. Returns the wake time, or None."""
    when = alarm_epoch - LEAD_SECS
    if when <= time.time() + 30:
        return None
    return when if _run(["sudo", "-n", PMSET, "schedule", "wake", _stamp(when)]) == 0 else None


def cancel(wake_epoch):
    if wake_epoch:
        _run(["sudo", "-n", PMSET, "schedule", "cancel", "wake", _stamp(wake_epoch)])
