"""Serve the built PWA at its regular local address using Python's standard library."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import webbrowser

HOST = "127.0.0.1"
PORT = 4173
ADDRESS = f"http://{HOST}:{PORT}/"
LAUNCH_ADDRESS = ADDRESS + "?english25k-launch=1"
DIST = Path(__file__).resolve().parents[1] / "dist"


class PreviewHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".webmanifest": "application/manifest+json",
    }

    def send_head(self):
        if self.headers.get("Host") != f"{HOST}:{PORT}":
            self.send_error(400)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    if not (DIST / "index.html").is_file() or not (DIST / "sw.js").is_file():
        print("Бракує локальної збірки. Виконайте pnpm build у папці проєкту.", file=sys.stderr)
        return 1

    handler = partial(PreviewHandler, directory=str(DIST))
    try:
        server = ThreadingHTTPServer((HOST, PORT), handler)
    except OSError as error:
        print(f"Не вдалося запустити сервер на порту {PORT}. {error}", file=sys.stderr)
        return 1

    with server:
        print(f"English 25K — {ADDRESS}", flush=True)
        print("Щоб зупинити сервер, закрийте це вікно або натисніть Ctrl+C.", flush=True)
        if not args.no_browser:
            try:
                if not webbrowser.open(LAUNCH_ADDRESS):
                    print(f"Відкрийте {LAUNCH_ADDRESS} у браузері.", flush=True)
            except OSError:
                print(f"Відкрийте {LAUNCH_ADDRESS} у браузері.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

    return 0


if __name__ == "__main__":
    sys.exit(main())
