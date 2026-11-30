from pathlib import Path
import sys

from PIL import Image, ImageDraw


def main(output, files):
    tiles = []
    for file in sorted(files):
        with Image.open(file) as source:
            image = source.convert("RGB")
            image.thumbnail((370, 500))
            tiles.append((Path(file).name, image))
    if not tiles:
        raise SystemExit("No screenshots were provided.")
    columns = min(4, len(tiles))
    width = max(image.width for _, image in tiles) + 20
    height = max(image.height for _, image in tiles) + 32
    rows = (len(tiles) + columns - 1) // columns
    sheet = Image.new("RGB", (columns * width, rows * height), "#242528")
    draw = ImageDraw.Draw(sheet)
    for i, (label, image) in enumerate(tiles):
        x, y = i % columns * width + 10, i // columns * height
        draw.text((x, y + 6), label, fill="white")
        sheet.paste(image, (x, y + 24))
    sheet.save(output)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
