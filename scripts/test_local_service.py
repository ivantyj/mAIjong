"""Isolated recovery check with a disposable HTTP server."""
import os
import signal
import socket
import sys
import threading
import time
import unittest
from unittest.mock import patch

import local_service as service


class Recovery(unittest.TestCase):
    def test_restart(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        processes = []
        popen = service.subprocess.Popen
        def spawn(*args, **kwargs):
            proc = popen(*args, **kwargs)
            processes.append(proc)
            return proc
        def ready(n):
            for _ in range(100):
                if len(processes) >= n and service.check(url)[0]:
                    return
                time.sleep(.1)
            self.fail("server did not recover")
        service.stop.clear()
        with patch.object(service.subprocess, "Popen", spawn), self.assertLogs("mj") as logs:
            thread = threading.Thread(target=service.supervise, args=("test", port,
                [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
                os.environ, "scripts", url, .3))
            thread.start()
            try:
                ready(1)
                processes[0].kill()
                ready(2)
                with patch.object(service, "check", return_value=(False, "simulated")):
                    time.sleep(1.6)
                ready(3)
            finally:
                service.stop.set()
                thread.join(15)
            self.assertFalse(thread.is_alive())
            self.assertTrue(all(p.poll() is not None for p in processes))
            self.assertIn(f"code={-signal.SIGKILL}", str(logs.output))
            self.assertIn("reason=health_failure", str(logs.output))


if __name__ == "__main__":
    unittest.main()
