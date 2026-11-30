import os
import unittest

import aero_workspace as aw

ITEM_KINDS = {"grid", "group", "image", "text", "shader", "target"}


def canvas_of(look):
    center = look["layouts"][0]["dump"]["center"]
    return center["children"][0]["children"][0]["info"]["panel"]


def walk(items):
    for item in items:
        yield item
        content = item.get("content", {})
        if content.get("kind") == "group":
            yield from walk(content["items"])


def named_assets(item):
    content = item.get("content", {})
    if content.get("kind") == "image" and content.get("asset"):
        yield content["asset"]
    looks = [item.get("hover"), item.get("pressed")]
    for case in item.get("cases") or []:
        if case.get("asset"):
            yield case["asset"]
        looks += [case.get("hover"), case.get("pressed")]
    for look in looks:
        if look and look.get("asset"):
            yield look["asset"]


class Aero(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.look = aw.bundle()
        cls.canvas = canvas_of(cls.look)
        cls.items = list(walk(cls.canvas["items"]))

    def test_names_only_assets_it_carries_and_keeps_them_small(self):
        carried = {asset["id"] for asset in self.look["assets"]}
        for item in self.items:
            for asset in named_assets(item):
                self.assertIn(asset, carried, f"{item['id']} names {asset}")

        for asset in self.look["assets"]:
            self.assertLessEqual(asset["bytes"], 256 * 1024, asset["file"])
        self.assertLessEqual(sum(a["bytes"] for a in self.look["assets"]), 3 * 1024 * 1024)

    def test_every_asset_on_disk_is_in_the_table(self):
        on_disk = sorted(f for f in os.listdir(aw.ASSETS) if f.endswith(".png"))
        self.assertEqual(on_disk, [asset["file"] for asset in self.look["assets"]])

    def test_holds_no_panel_that_reaches_the_network(self):
        dump = str(self.look["layouts"])
        for kind in ["biography", "artist grid", "metadata", "lyrics", "stations"]:
            self.assertNotIn(f"'panel_name': '{kind}'", dump, f"Aero holds a {kind} panel")

    def test_paints_its_bokeh_behind_the_hills_and_the_shard(self):
        depth = {item["id"]: item["place"]["position"][2] for item in self.canvas["items"]}
        for front in ["hills-back", "hills-front", "shard"]:
            self.assertLess(depth["air"], depth[front], f"the bokeh paints over {front}")

    def test_every_item_is_a_kind_rox_draws(self):
        for item in self.items:
            self.assertIn(item["content"]["kind"], ITEM_KINDS, item["id"])

    def test_its_screen_names_the_renderer_and_the_look_requires_it(self):
        targets = [item for item in self.items if item["content"]["kind"] == "target"]
        self.assertEqual(len(targets), 1)
        self.assertEqual(targets[0]["content"]["owner"], f"plugin:{aw.RENDERER}")
        self.assertEqual(self.look["requires"], [f"renderer/{aw.RENDERER}"])

    def test_its_card_names_it_and_its_terms(self):
        meta = self.look["meta"]
        self.assertEqual(self.look["name"], "Aero")
        for field in ["author", "description", "version", "license", "created", "updated"]:
            self.assertTrue(meta.get(field, "").strip(), field)
        self.assertEqual(meta["version"], aw.VERSION)
        self.assertEqual(meta["license"], "MIT OR Apache-2.0")

    def test_previews_are_files_rox_takes(self):
        self.assertLessEqual(len(aw.PREVIEWS), 6)
        for file, theme, caption in aw.PREVIEWS:
            path = os.path.join(aw.PREVIEWS_DIR, file)
            self.assertTrue(os.path.isfile(path), file)
            self.assertLessEqual(os.path.getsize(path), 2 << 20, file)
            self.assertIn(theme, ("light", "dark"), file)
            self.assertLessEqual(len(caption), 120, file)
            self.assertTrue(file.endswith((".png", ".jpg", ".webp")), file)


if __name__ == "__main__":
    unittest.main()
