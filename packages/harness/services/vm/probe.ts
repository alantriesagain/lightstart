// What a VM host offers (REMOTE.md, "Virtual machines on a host"), asked in one script: the OS, the
// architecture, the QEMU binary and qemu-img of its own folder, the accelerator, the aarch64 UEFI
// firmware, the ISO tool and the home folder. The parser is pure, so a test feeds it a sample.

/** What the host answered. */
export class HostFacts {
  /** `uname -s`: "Linux" or "Darwin". */
  os = "";
  /** `uname -m`, normalized: "x86_64" or "aarch64". */
  arch = "";
  /** The QEMU system binary for this architecture, "" when none. */
  qemuSystem = "";
  /** qemu-img from the QEMU binary's folder, "" when none; never from PATH's first hit. */
  qemuImg = "";
  /** "kvm", "hvf" or "tcg". */
  accel = "tcg";
  /** The aarch64 UEFI firmware, "" when none or not aarch64. */
  firmware = "";
  /** "genisoimage", "xorriso", "mkisofs" or "hdiutil"; "" when none. */
  isoTool = "";
  /** The host's home folder. */
  home = "";

  get isMac(): boolean {
    return this.os === "Darwin";
  }

  get isArm(): boolean {
    return this.arch === "aarch64";
  }
}

/** `uname -m` as the two names the rest of the code uses. */
export const normalizeArch = (value: string): string => {
  if (value === "aarch64" || value === "arm64") return "aarch64";
  if (value === "x86_64" || value === "amd64") return "x86_64";
  return value;
};

/** The one script a probe runs; its output is `key=value` lines. */
export const probeScript = (): string => {
  return [
    "sys=$(uname -s)",
    "mach=$(uname -m)",
    "printf 'os=%s\\n' \"$sys\"",
    "printf 'arch=%s\\n' \"$mach\"",
    "printf 'home=%s\\n' \"$HOME\"",
    "case \"$mach\" in",
    "  aarch64|arm64) qarch=aarch64 ;;",
    "  *) qarch=x86_64 ;;",
    "esac",
    "qemu=''",
    "if [ \"$sys\" = 'Darwin' ] && [ -x \"/opt/homebrew/bin/qemu-system-$qarch\" ]; then",
    "  qemu=\"/opt/homebrew/bin/qemu-system-$qarch\"",
    "fi",
    "if [ -z \"$qemu\" ] && [ -x \"/usr/bin/qemu-system-$qarch\" ]; then",
    "  qemu=\"/usr/bin/qemu-system-$qarch\"",
    "fi",
    "if [ -z \"$qemu\" ]; then qemu=$(command -v \"qemu-system-$qarch\" 2>/dev/null || true); fi",
    "printf 'qemu=%s\\n' \"$qemu\"",
    "qimg=''",
    "if [ -n \"$qemu\" ]; then",
    "  qdir=$(dirname \"$qemu\")",
    "  if [ -x \"$qdir/qemu-img\" ]; then qimg=\"$qdir/qemu-img\"; fi",
    "fi",
    "printf 'qemu-img=%s\\n' \"$qimg\"",
    "accel=tcg",
    "if [ \"$sys\" = 'Darwin' ]; then",
    "  accel=hvf",
    "elif [ -r /dev/kvm ] && [ -w /dev/kvm ]; then",
    "  accel=kvm",
    "fi",
    "printf 'accel=%s\\n' \"$accel\"",
    "fw=''",
    "if [ \"$qarch\" = 'aarch64' ] && [ -n \"$qemu\" ]; then",
    "  qshare=$(dirname \"$(dirname \"$qemu\")\")/share/qemu",
    "  if [ -r \"$qshare/edk2-aarch64-code.fd\" ]; then fw=\"$qshare/edk2-aarch64-code.fd\"; fi",
    "fi",
    "printf 'firmware=%s\\n' \"$fw\"",
    "iso=''",
    "if [ \"$sys\" = 'Darwin' ]; then",
    "  if command -v hdiutil >/dev/null 2>&1; then iso=hdiutil; fi",
    "else",
    "  for t in genisoimage xorriso mkisofs; do",
    "    if command -v \"$t\" >/dev/null 2>&1; then iso=$t; break; fi",
    "  done",
    "fi",
    "printf 'iso=%s\\n' \"$iso\"",
  ].join("\n");
};

/** The script's output as facts; a missing key keeps its default. */
export const parseHostFacts = (text: string): HostFacts => {
  const facts = new HostFacts();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length === 0) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq);
    const value = line.slice(eq + 1);
    if (key === "os") facts.os = value;
    else if (key === "arch") facts.arch = normalizeArch(value);
    else if (key === "qemu") facts.qemuSystem = value;
    else if (key === "qemu-img") facts.qemuImg = value;
    else if (key === "accel") facts.accel = value;
    else if (key === "firmware") facts.firmware = value;
    else if (key === "iso") facts.isoTool = value;
    else if (key === "home") facts.home = value;
  }
  return facts;
};
