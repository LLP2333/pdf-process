"""运行中的单容器验收。仅使用 Python 标准库，可在生产镜像内运行。"""
import importlib.util
import json
import unittest
from html.parser import HTMLParser
from urllib.request import urlopen


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "script" and "src" in attributes:
            self.paths.append(attributes["src"])
        if tag == "link" and attributes.get("rel") == "stylesheet":
            self.paths.append(attributes["href"])


class DeploymentTest(unittest.TestCase):
    def test_runtime(self):
        for package in ("pytest", "httpx"):
            self.assertIsNone(importlib.util.find_spec(package))

    def test_page_and_api(self):
        base = "http://127.0.0.1:8000"
        with urlopen(base + "/api/health", timeout=10) as response:
            self.assertEqual(json.load(response)["status"], "ok")
        assets = Assets()
        with urlopen(base + "/", timeout=10) as response:
            assets.feed(response.read().decode())
        for suffix in (".js", ".css"):
            self.assertTrue(any(path.endswith(suffix) for path in assets.paths))
        for path in assets.paths:
            self.assertTrue(path.startswith("/assets/"))
            with urlopen(base + path, timeout=10) as response:
                self.assertNotEqual(response.headers.get_content_type(), "text/html")
                self.assertTrue(response.read(1))


if __name__ == "__main__":
    unittest.main()
