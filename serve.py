"""
Hosur Food Rescue - Local Development Server
Run this script to view and test the application in your browser.
Usage:
    py serve.py
"""

import http.server
import socketserver
import webbrowser
import os
import sys

PORT = 8000
DIRECTORY = os.path.dirname(os.path.abspath(__file__))

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

def run():
    os.chdir(DIRECTORY)
    with socketserver.TCPServer(("", PORT), Handler) as httpd:
        url = f"http://localhost:{PORT}"
        print("=" * 65)
        print("🍲 AnnaSeva Hosur - Community Food Rescue & Sharing Platform")
        print("=" * 65)
        print(f"Server running at: {url}")
        print("Opening in your default browser...")
        print("Press Ctrl+C to stop the server.")
        print("=" * 65)
        
        try:
            webbrowser.open(url)
        except Exception:
            pass
            
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server. Goodbye!")

if __name__ == "__main__":
    run()
