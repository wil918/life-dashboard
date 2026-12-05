#!/bin/bash
# Double-click on a Mac to start the dashboard and open it in your browser.
cd "$(dirname "$0")"
(sleep 1 && open "http://localhost:8787") &
python3 server.py
