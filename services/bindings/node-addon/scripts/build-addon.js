const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const nodeAddonApiDir = path.dirname(require.resolve("node-addon-api/package.json"));
const cmakeJsPkg = require.resolve("cmake-js/package.json");
const cmakeJsBin = path.join(path.dirname(cmakeJsPkg), "bin", "cmake-js");

const vsDeps = path.resolve(rootDir, "..", "..", "code-engine", "build", "vs2026", "_deps");
const args = [
  "compile",
  "--CDNODE_ADDON_API_DIR=" + nodeAddonApiDir.replace(/\\/g, "/"),
];

if (fs.existsSync(vsDeps)) {
  args.push("--CDFETCHCONTENT_BASE_DIR=" + vsDeps.replace(/\\/g, "/"));
}

if (process.platform === "win32") {
  const vs2026 = "C:\\Program Files\\Microsoft Visual Studio\\18\\Community";
  if (fs.existsSync(vs2026)) {
    args.push("-G", "Visual Studio 18 2026", "-A", "x64");
  }
}

execFileSync(process.execPath, [cmakeJsBin, ...args], {
  cwd: rootDir,
  stdio: "inherit",
});
