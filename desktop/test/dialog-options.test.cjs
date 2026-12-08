const test = require("node:test");
const assert = require("node:assert/strict");
const { openDialogOptions } = require("../lib/dialog-options.cjs");

test("uses a directory picker for folder paths", () => {
  assert.deepEqual(openDialogOptions("选择 Mods 目录"), {
    title: "选择 Mods 目录",
    properties: ["openDirectory", "createDirectory"],
  });
});

test("uses a filtered file picker for archive paths", () => {
  assert.deepEqual(openDialogOptions("选择原版资源 ZIP", ["zip"]), {
    title: "选择原版资源 ZIP",
    properties: ["openFile"],
    filters: [{ name: "ZIP", extensions: ["zip"] }],
  });
});

test("drops invalid extension filters", () => {
  const options = openDialogOptions("选择文件", ["zip", "../bad", 7]);
  assert.deepEqual(options.filters, [{ name: "ZIP", extensions: ["zip"] }]);
});
