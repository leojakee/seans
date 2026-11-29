"""Verify the three FrostWire 2.1.3.0 artifacts used by the Android prototype."""

import argparse
import hashlib
from pathlib import Path
import struct
import zipfile

ARTIFACTS = {
    "java": ("2d31222543d1eafde8334fc896a53282db3f18d8f9e87a0ce6b90dcac5881f33", None, None),
    "arm64": ("1b5944378b305f3e98c94e8c556910f2c497a883d2513d040a273640bfa20a5c",
              "lib/arm64-v8a/libjlibtorrent.so", 183),
    "x86_64": ("757e2dd0962654c8a34e8e4637b2610e8a6f91b9597601d3b0b5c3ccf36bfa91",
               "lib/x86_64/libjlibtorrent.so", 62),
}
PAGE_SIZE = 16 * 1024


def verify_elf(data, machine):
    if len(data) < 64 or data[:7] != b"\x7fELF\x02\x01\x01":
        raise ValueError("expected little-endian ELF64")
    if struct.unpack_from("<HH", data, 16) != (3, machine):
        raise ValueError("wrong ELF type or architecture")
    table = struct.unpack_from("<Q", data, 32)[0]
    entry_size, count = struct.unpack_from("<HH", data, 54)
    if entry_size != 56 or table + count * entry_size > len(data):
        raise ValueError("invalid ELF program header table")

    loads = 0
    for location in range(table, table + count * entry_size, entry_size):
        kind, _, offset, address, _, size, memory, alignment = struct.unpack_from("<II6Q", data, location)
        if kind != 1:
            continue
        loads += 1
        if (alignment < PAGE_SIZE or alignment & (alignment - 1)
                or offset % alignment != address % alignment
                or offset + size > len(data) or size > memory):
            raise ValueError(f"invalid or misaligned PT_LOAD at offset {offset:#x}")
    if not loads:
        raise ValueError("ELF has no loadable segments")
    return loads


def verify(path, expected, library, machine):
    with path.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != expected:
        raise ValueError(f"{path.name}: SHA-256 mismatch ({actual})")
    if library is None:
        print(f"{path.name}: SHA-256 verified")
        return
    with zipfile.ZipFile(path) as archive:
        libraries = [name for name in archive.namelist() if name.endswith(".so")]
        if libraries != [library]:
            raise ValueError(f"{path.name}: unexpected libraries {libraries}")
        count = verify_elf(archive.read(library), machine)
    print(f"{path.name}: SHA-256, ABI and {count} load segments verified for 16 KiB")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ARTIFACTS:
        parser.add_argument(f"--{name}", type=Path, required=True)
    args = parser.parse_args()
    for name, artifact in ARTIFACTS.items():
        verify(getattr(args, name), *artifact)


if __name__ == "__main__":
    main()
