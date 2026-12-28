const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const three = path.join(path.dirname(require.resolve("three")), "three.webgpu.js");

config.resolver.assetExts.push("glb");
// One build of three, or the addons bring in the WebGL one as well.
config.resolver.resolveRequest = (context, name, platform) =>
  name === "three" || name === "three/webgpu"
    ? { type: "sourceFile", filePath: three }
    : context.resolveRequest(context, name, platform);

module.exports = config;
