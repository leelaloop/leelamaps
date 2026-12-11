#!/bin/bash
cd /home/leela/leelamaps
exec /home/leela/leelamaps/venv/bin/python3 -m gunicorn --no-control-socket   --worker-class geventwebsocket.gunicorn.workers.GeventWebSocketWorker   --workers 2   --timeout 120   --max-requests 500   --max-requests-jitter 50   --bind unix:/home/leela/leelamaps/leelamaps.sock   leelamaps:app
