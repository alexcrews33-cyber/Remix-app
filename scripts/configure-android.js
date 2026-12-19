"use strict";

const fs = require("node:fs");
const path = require("node:path");

function configureAndroidProject(projectRoot) {
  const manifestPath = path.join(projectRoot, "app", "src", "main", "AndroidManifest.xml");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Android manifest was not found at ${manifestPath}. Run "npx cap add android" first.`);
  }

  let manifest = fs.readFileSync(manifestPath, "utf8");
  if (!manifest.includes('android:networkSecurityConfig="@xml/network_security_config"')) {
    if (!/<application\b/.test(manifest)) {
      throw new Error("Android manifest does not contain an application element.");
    }
    manifest = manifest.replace(
      /<application\b/,
      '<application android:networkSecurityConfig="@xml/network_security_config"',
    );
    fs.writeFileSync(manifestPath, manifest);
  }

  const xmlDirectory = path.join(projectRoot, "app", "src", "main", "res", "xml");
  fs.mkdirSync(xmlDirectory, { recursive: true });
  fs.writeFileSync(
    path.join(xmlDirectory, "network_security_config.xml"),
    `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
</network-security-config>
`,
  );
}

if (require.main === module) {
  configureAndroidProject(path.resolve(__dirname, "..", "android"));
}

module.exports = { configureAndroidProject };
