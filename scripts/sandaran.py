"""Eksport semua dokumen dan metadata. Memerlukan Python 3.9+."""
import argparse
import getpass
import hashlib
import http.cookiejar
import json
from pathlib import Path
from urllib.parse import urlsplit, urlencode
from urllib.request import build_opener, HTTPCookieProcessor, Request
from uuid import uuid4


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="Alamat HTTPS portal atau alamat setempat")
    parser.add_argument("folder", type=Path, help="Folder destinasi")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    address = urlsplit(base)
    if address.scheme != "https" and not (address.scheme == "http" and address.hostname in {"localhost", "127.0.0.1"}):
        parser.error("Gunakan HTTPS bagi portal dalam talian.")
    client = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
    client.addheaders = [('User-Agent', 'Pusat-Sumber-Digital-Sandaran/1.0')]
    username = input("ID pentadbir: ")
    password = getpass.getpass("Kata laluan: ")
    login = Request(base + "/api/login", data=json.dumps({"username": username, "password": password}).encode(), headers={"Content-Type": "application/json"})
    with client.open(login) as response:
        response.read()
    try:
        with client.open(base + "/api/admin/export") as response:
            manifest = json.load(response)
        folder = args.folder / ("sandaran-" + uuid4().hex)
        folder.mkdir(parents=True)
        for index, item in enumerate(manifest["files"], 1):
            name = item["object"]
            if not name or Path(name).name != name or name in {".", ".."}:
                raise ValueError("Nama objek storan tidak sah.")
            digest = hashlib.sha256()
            endpoint = base + "/api/files/" + item["id"] + "/download?" + urlencode({"object": name})
            with client.open(endpoint) as response, (folder / name).open("xb") as output:
                while chunk := response.read(1024 * 1024):
                    output.write(chunk)
                    digest.update(chunk)
            if digest.hexdigest() != item["digest"]:
                raise RuntimeError("Semakan kandungan gagal: " + item["filename"])
            print(f"{index}/{len(manifest['files'])}: {item['filename']}")
        (folder / "metadata.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        print("Sandaran lengkap:", folder)
    finally:
        with client.open(Request(base + "/api/logout", data=b"{}", headers={"Content-Type": "application/json"})):
            pass


if __name__ == "__main__":
    main()
