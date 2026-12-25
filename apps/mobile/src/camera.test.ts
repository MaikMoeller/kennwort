import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The QR scan (one-time codes, Google Authenticator's export) asks for the camera with getUserMedia.
// Wry passes that on as Android's question for CAMERA (RustWebChromeClient.kt), which Android
// refuses without asking unless the manifest names the permission. CAMERA implies that the phone
// must have a camera with autofocus, so both features are declared as not required:
// https://developer.android.com/guide/topics/manifest/uses-feature-element#permissions-features
//
// KENNWORT_ANDROID_MANIFEST: the merged manifest of a Gradle build, as in backup.test.ts
const manifest = readFileSync(
  process.env.KENNWORT_ANDROID_MANIFEST ??
    join(import.meta.dirname, "../src-tauri/gen/android/app/src/main/AndroidManifest.xml"),
  "utf8",
);
const elements = [
  ...new DOMParser().parseFromString(manifest, "application/xml").querySelectorAll("manifest > *"),
];
const named = (tag: string, name: string) =>
  elements.filter((e) => e.tagName === tag && e.getAttribute("android:name") === name);

describe("the camera of the app", () => {
  it("may be asked for", () => {
    expect(named("uses-permission", "android.permission.CAMERA")).toHaveLength(1);
  });

  it.each(["android.hardware.camera", "android.hardware.camera.autofocus"])(
    "is not needed to install the app: %s",
    (feature) => {
      const required = named("uses-feature", feature).map((e) =>
        e.getAttribute("android:required"),
      );
      expect(required).toEqual(["false"]);
    },
  );

  it("comes without the microphone", () => {
    expect(named("uses-permission", "android.permission.RECORD_AUDIO")).toEqual([]);
  });

  it("is all the page can ask for, and Android asks the person", () => {
    const read = (name: string) =>
      readFileSync(join(import.meta.dirname, "../src-tauri/src", name), "utf8");
    expect(read("lib.rs")).toContain(".on_permission_request(|_, kind| camera::permission(kind))");
    expect(read("camera.rs").match(/^ {4}.* => .*$/gm)).toEqual([
      "    PermissionKind::Camera => PermissionResponse::Default,",
      "    _ => PermissionResponse::Deny,",
    ]);
  });
});

// Without this text iOS ends an app that asks for the camera
it("iOS can say what the camera is for", () => {
  const project = readFileSync(
    join(import.meta.dirname, "../src-tauri/gen/apple/project.yml"),
    "utf8",
  );
  expect(project).toMatch(/^ {8}NSCameraUsageDescription: \S/m);
});
