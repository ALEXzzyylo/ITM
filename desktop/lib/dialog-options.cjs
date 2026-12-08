function openDialogOptions(title, extensions) {
  const fileExtensions = Array.isArray(extensions)
    ? extensions.filter((extension) => typeof extension === "string" && /^[a-z0-9]+$/i.test(extension))
    : [];
  return fileExtensions.length
    ? {
        title: String(title || "选择文件"),
        properties: ["openFile"],
        filters: [{ name: "ZIP", extensions: fileExtensions }],
      }
    : {
        title: String(title || "选择文件夹"),
        properties: ["openDirectory", "createDirectory"],
      };
}

module.exports = { openDialogOptions };
