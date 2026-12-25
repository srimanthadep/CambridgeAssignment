"""Account-scoped notifications for the single ASGI worker hosting the workspace."""

import asyncio
import threading

from starlette.websockets import WebSocket, WebSocketDisconnect


_listeners = {}
_lock = threading.Lock()


def publish(owner, event, **fields):
    """Called by Flask request handlers and background threads."""
    message = {"event": event, **fields}
    with _lock:
        for queue, (user, loop) in _listeners.items():
            if (owner is None or owner == user) and not loop.is_closed():
                loop.call_soon_threadsafe(_enqueue, queue, message)


def _enqueue(queue, message):
    if queue.full():
        queue.get_nowait()
        message = {"event": "sync"}
    queue.put_nowait(message)


async def serve(scope, receive, send, authenticate):
    socket = WebSocket(scope, receive, send)
    await socket.accept()
    queue = asyncio.Queue(maxsize=64)
    reader = None
    try:
        token = await asyncio.wait_for(socket.receive_text(), timeout=10)
        user = await asyncio.to_thread(authenticate, token, socket.headers.get("origin"))
        if not user:
            await socket.close(code=4401)
            return
        loop = asyncio.get_running_loop()
        with _lock:
            _listeners[queue] = user, loop
        await socket.send_json({"event": "ready"})
        reader = asyncio.create_task(socket.receive())
        deadline = loop.time() + 600
        while loop.time() < deadline:
            incoming = asyncio.create_task(queue.get())
            try:
                done, _ = await asyncio.wait(
                    (incoming, reader), timeout=25, return_when=asyncio.FIRST_COMPLETED
                )
                if reader in done:
                    return
                await socket.send_json(incoming.result() if done else {"event": "heartbeat"})
            finally:
                incoming.cancel()
        await socket.close(code=1000)
    except (WebSocketDisconnect, TimeoutError, OSError):
        return
    finally:
        if reader:
            reader.cancel()
        with _lock:
            _listeners.pop(queue, None)
