// What a host must do to hold a VM (REMOTE.md, "Virtual machines on a host"): the Debian cloud
// image, the files under ~/.lightcode/vms/, the cloud-init seed, the qcow2 overlay and the QEMU
// argv. Pure, so a test checks both a Linux x86_64 host and a macOS aarch64 one.
import { join } from "node:path";
import { HostFacts } from "./probe.ts";
import { identity } from "../../identity.ts";

/** A shell word, quoted for `sh`. */
export const shellQuote = (value: string): string => "'" + value.replace(/'/g, "'\\''") + "'";

/** The Debian cloud image for an architecture. */
export class CloudImage {
  file = "";
  url = "";
}

/** The image's file name and download URL for `arch` ("amd64" or "arm64"). */
export const imageFileFor = (arch: string): string => {
  const name = arch === "aarch64" ? "arm64" : "amd64";
  return "debian-13-genericcloud-" + name + ".qcow2";
};

export const cloudImageFor = (facts: HostFacts): CloudImage => {
  const image = new CloudImage();
  image.file = imageFileFor(facts.arch);
  image.url = "https://cloud.debian.org/images/cloud/trixie/latest/" + image.file;
  return image;
};

/** A VM to make. */
export class VmSpec {
  name = "";
  memory = 4096;
  cpus = 4;
  diskGb = 40;
  /** The client's public key, written into the agent user. */
  publicKey = "";
  /** The VM's user. */
  user = "agent";
  /** A local cloud image to copy into the host's cache instead of downloading; "" to download. */
  imageSource = "";
}

/** Every path a VM owns on its host. */
export class VmPaths {
  root = "";
  imagesDir = "";
  image = "";
  dir = "";
  disk = "";
  seed = "";
  seedDir = "";
  userData = "";
  metaData = "";
  vmJson = "";
  pid = "";
  console = "";

  static of(home: string, name: string, imageFile: string): VmPaths {
    const paths = new VmPaths();
    paths.root = join(home, identity.storeFolder, "vms");
    paths.imagesDir = join(paths.root, "images");
    paths.image = join(paths.imagesDir, imageFile);
    paths.dir = join(paths.root, name);
    paths.disk = join(paths.dir, "disk.qcow2");
    paths.seed = join(paths.dir, "seed.iso");
    paths.seedDir = join(paths.dir, "seed");
    paths.userData = join(paths.seedDir, "user-data");
    paths.metaData = join(paths.seedDir, "meta-data");
    paths.vmJson = join(paths.dir, "vm.json");
    paths.pid = join(paths.dir, "qemu.pid");
    paths.console = join(paths.dir, "console.log");
    return paths;
  }
}

/** The cloud-init user-data: the agent user with its key and passwordless sudo, and the tools. */
export const userData = (spec: VmSpec): string => {
  const lines: string[] = [
    "#cloud-config",
    "hostname: " + spec.name,
    "disable_root: true",
    "ssh_pwauth: false",
    "ssh_deletekeys: false",
    "",
    "users:",
    "  - name: " + spec.user,
    "    shell: /bin/bash",
    "    lock_passwd: true",
    "    sudo: 'ALL=(ALL) NOPASSWD:ALL'",
    "    ssh_authorized_keys:",
    "      - " + spec.publicKey.trim(),
    "",
    "package_update: true",
    "packages:",
    "  - git",
    "  - ripgrep",
    "  - curl",
    "  - ca-certificates",
    "  - build-essential",
    "  - clang",
  ];
  return lines.join("\n") + "\n";
};

/** The cloud-init meta-data naming the instance. */
export const metaData = (spec: VmSpec): string => {
  const lines: string[] = [
    "instance-id: " + identity.name + "-vm-" + spec.name,
    "local-hostname: " + spec.name,
  ];
  return lines.join("\n") + "\n";
};

/** The ISO tool's command for the seed, with every path quoted; "" when the host has no tool. */
export const isoCommand = (facts: HostFacts, paths: VmPaths): string => {
  const tool = facts.isoTool;
  if (tool === "genisoimage" || tool === "mkisofs") {
    return [
      tool,
      "-quiet",
      "-output", shellQuote(paths.seed),
      "-volid", "cidata",
      "-joliet",
      "-rock",
      shellQuote(paths.userData),
      shellQuote(paths.metaData),
    ].join(" ");
  }
  if (tool === "xorriso") {
    return [
      "xorriso",
      "-as", "mkisofs",
      "-volid", "cidata",
      "-joliet",
      "-rock",
      "-o", shellQuote(paths.seed),
      shellQuote(paths.userData),
      shellQuote(paths.metaData),
    ].join(" ");
  }
  if (tool === "hdiutil") {
    return [
      "hdiutil", "makehybrid",
      "-iso",
      "-joliet",
      "-default-volume-name", "cidata",
      "-o", shellQuote(paths.seed),
      shellQuote(paths.seedDir),
    ].join(" ");
  }
  return "";
};

/** The overlay's qemu-img line: qemu-img from the QEMU binary's folder, never from PATH. */
export const overlayCommand = (facts: HostFacts, paths: VmPaths, spec: VmSpec): string => {
  return [
    shellQuote(facts.qemuImg),
    "create",
    "-f", "qcow2",
    "-F", "qcow2",
    "-b", shellQuote(paths.image),
    shellQuote(paths.disk),
    shellQuote(String(spec.diskGb) + "G"),
  ].join(" ");
};

/** The QEMU argv, raw (the command quoting is qemuCommand's). */
export const qemuArgv = (facts: HostFacts, spec: VmSpec, paths: VmPaths, port: number): string[] => {
  const argv: string[] = [
    facts.qemuSystem,
    "-daemonize",
    "-pidfile", paths.pid,
    "-display", "none",
    "-serial", "file:" + paths.console,
    "-m", String(spec.memory),
    "-smp", String(spec.cpus),
  ];
  if (facts.accel === "kvm") {
    argv.push("-accel", "kvm", "-cpu", "host");
  } else if (facts.accel === "hvf") {
    argv.push("-accel", "hvf", "-cpu", "host");
  } else {
    argv.push("-accel", "tcg");
  }
  if (facts.isArm) {
    argv.push("-machine", "virt");
    if (facts.firmware.length > 0) {
      argv.push("-bios", facts.firmware);
    }
  }
  argv.push(
    "-drive", "file=" + paths.disk + ",if=virtio,format=qcow2",
    "-drive", "file=" + paths.seed + ",if=virtio,format=raw,readonly=on",
    "-netdev", "user,id=n0,hostfwd=tcp:127.0.0.1:" + String(port) + "-:22",
    "-device", "virtio-net-pci,netdev=n0",
  );
  return argv;
};

/** The QEMU argv as one shell line, every word quoted. */
export const qemuCommand = (facts: HostFacts, spec: VmSpec, paths: VmPaths, port: number): string => {
  const argv = qemuArgv(facts, spec, paths, port);
  const words: string[] = [];
  for (const arg of argv) words.push(shellQuote(arg));
  return words.join(" ");
};

/** The highest port among `used` plus one, starting at 2300. */
export const nextPort = (used: number[]): number => {
  let highest = 2299;
  for (const port of used) {
    if (Number.isInteger(port) && port > highest) highest = port;
  }
  return highest + 1;
};
