import { defineMobile } from "@lightstart/mobile";

export default defineMobile({
  appId: "com.example.mobilefixture",
  name: "Mobile Fixture",
  version: { name: "1.0.0", code: 1 },
  orientation: "portrait",
  minSdk: 26,
  shareTarget: { path: "/capture", types: ["image/*", "video/*", "text/plain"] },
  resultTarget: { capture: "/camera", pick: "/pick" },
  cameraApp: "com.example.camera",
  strings: { echo_greeting: "Hello & welcome" },
  resources: "mobile/res",
  permissions: ["android.permission.ACCESS_COARSE_LOCATION", "android.permission.VIBRATE", "android.permission.RECORD_AUDIO"],
  deepLinks: ["https://app.example.com/auth/callback"],
  ios: {
    resources: "mobile/ios-res",
    usage: { NSCameraUsageDescription: "Take a photo for the fixture." },
    info: { FixtureBuildKey: "fixture" },
  },
});
