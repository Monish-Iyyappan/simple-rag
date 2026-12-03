import threading
import time
from collections import OrderedDict

class LruCache:
    def __init__(self, max_size: int, ttl_seconds: float = 0):
        self._max_size = max_size
        self._ttl = ttl_seconds
        self._map: OrderedDict[str, tuple[object, float]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key:str):
        with self._lock:
            if key not in self._map:
                return None

            value, expires_at = self._map[key]
            if self._ttl > 0 and time.time() > expires_at:
                del self._map[key]
                return None
            
            self._map.move_to_end(key)
            return value

    def put(self, key: str, value):
        with self._lock:
            expires_at = (time.time() + self._ttl) if self._ttl > 0 else float("inf")
            self._map[key] = (value, expires_at)
            self._map.move_to_end(key)

            if len(self._map) > self._max_size:
                self._map.popitem(last = False)

    def clear(self):
        with self._lock:
            self._map.clear()