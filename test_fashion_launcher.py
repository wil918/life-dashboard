"""The fashion tool launcher: finds the tool and its Python, and never starts a second copy."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import fashion_launcher as fl


class Launcher(unittest.TestCase):
    def test_autostart_off(self):
        with mock.patch.dict(os.environ, {"FASHION_TOOL_AUTOSTART": "0"}):
            self.assertIn("off", fl.start())

    def test_leaves_a_running_tool_alone(self):
        with mock.patch.object(fl, "running", return_value=True), mock.patch("subprocess.Popen") as popen:
            self.assertIn("already running", fl.start())
            popen.assert_not_called()

    def test_missing_folder_is_reported(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(fl, "running", return_value=False), \
                mock.patch.dict(os.environ, {"FASHION_TOOL_DIR": d}):
            self.assertIn("not found", fl.start())

    def test_starts_light_with_the_folders_venv(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(fl, "running", return_value=False), \
                mock.patch.dict(os.environ, {"FASHION_TOOL_DIR": d}), mock.patch("subprocess.Popen") as popen, \
                mock.patch.object(fl, "LOG", Path(d) / "log"), mock.patch("atexit.register"):
            (Path(d) / "app.py").write_text("")
            (Path(d) / "venv" / "bin").mkdir(parents=True)
            (Path(d) / "venv" / "bin" / "python3").write_text("")
            fl.start()
            args, kwargs = popen.call_args
            self.assertEqual(args[0], [str(Path(d) / "venv/bin/python3"), "app.py", "--light"])
            self.assertEqual(kwargs["env"]["FASHION_LIGHT"], "1")
            fl._proc = None


if __name__ == "__main__":
    unittest.main()
