// ── The only module that knows the OS ──
// A program with FFI can do anything its user can, so Deno's permissions are no sandbox for this one.

const WINDOWS = Deno.build.os === "windows";

/**
 * A block rox lends, as this OS names it: an fd on Linux and macOS, a section handle's value on
 * Windows. rox duplicates a handle straight into this process, so its value is ours to map.
 */
export type Lent = number;

/** The block from what rox said: the fd from the environment or hello, or hello's handle. */
export function lent(fd: string | number | null | undefined, handle: number | null | undefined): Lent | null {
  if (WINDOWS) {
    return Number.isInteger(handle) && handle! > 0 ? handle! : null;
  }

  const value = Number(fd ?? NaN);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

// ── Linux and macOS ──

const PROT_READ = 1;
const PROT_WRITE = 2;
const MAP_SHARED = 1;
const SEEK_END = 2;

interface Os {
  library: string;
  clockMonotonic: number;
}

const OSES: Partial<Record<typeof Deno.build.os, Os>> = {
  linux: { library: "libc.so.6", clockMonotonic: 1 },
  darwin: { library: "libSystem.B.dylib", clockMonotonic: 6 },
};

const SYMBOLS = {
  mmap: { parameters: ["pointer", "usize", "i32", "i32", "i32", "i64"], result: "pointer" },
  lseek: { parameters: ["i32", "i64", "i32"], result: "i64" },
  clock_gettime: { parameters: ["i32", "buffer"], result: "i32" },
} as const;

let libc: Deno.DynamicLibrary<typeof SYMBOLS>["symbols"] | null = null;

function os(): Os {
  const found = OSES[Deno.build.os];
  if (found === undefined) {
    throw new Error(`rox-three can't map rox's shared memory on ${Deno.build.os}`);
  }
  return found;
}

function symbols() {
  libc ??= Deno.dlopen(os().library, SYMBOLS).symbols;
  return libc;
}

// macOS answers lseek on a shared memory fd with ESPIPE, so the size there comes from fstat.
// `struct stat` is 144 bytes on both of its architectures, with st_size 96 bytes in. On x86-64 the
// plain symbol is the old layout with a 32-bit inode.
const STAT_BYTES = 144;
const STAT_SIZE_AT = 96;

const DARWIN = {
  fstat: {
    name: Deno.build.arch === "x86_64" ? "fstat$INODE64" : "fstat",
    parameters: ["i32", "buffer"],
    result: "i32",
  },
} as const;

let darwin: Deno.DynamicLibrary<typeof DARWIN>["symbols"] | null = null;

function fileSize(fd: number): number {
  if (Deno.build.os !== "darwin") {
    return Number(symbols().lseek(fd, 0n, SEEK_END));
  }

  darwin ??= Deno.dlopen(os().library, DARWIN).symbols;
  const stat = new Uint8Array(STAT_BYTES);
  if (darwin.fstat(fd, stat) !== 0) {
    return -1;
  }

  return Number(new DataView(stat.buffer).getBigInt64(STAT_SIZE_AT, true));
}

function mapFd(fd: number, length: number, writable: boolean): Uint8Array {
  const size = fileSize(fd);
  if (size < length) {
    throw new Error(`fd ${fd} holds ${size} bytes, not the ${length} rox's layout says`);
  }

  const prot = writable ? PROT_READ | PROT_WRITE : PROT_READ;
  const at = symbols().mmap(null, BigInt(length), prot, MAP_SHARED, fd, 0n);

  // MAP_FAILED is (void *) -1.
  if (at === null || Deno.UnsafePointer.value(at) === 0xffff_ffff_ffff_ffffn) {
    throw new Error(`mmap of fd ${fd} failed`);
  }
  return new Uint8Array(Deno.UnsafePointerView.getArrayBuffer(at, length));
}

// ── Windows ──

// rox duplicates the frames with map read and map write, and the cover and spectrum with map read
// alone. A view asking for more than the handle holds fails.
const FILE_MAP_WRITE = 0x0002;
const FILE_MAP_READ = 0x0004;

const KERNEL32 = {
  MapViewOfFile: { parameters: ["pointer", "u32", "u32", "u32", "usize"], result: "pointer" },
  GetLastError: { parameters: [], result: "u32" },
  QueryPerformanceCounter: { parameters: ["buffer"], result: "i32" },
  QueryPerformanceFrequency: { parameters: ["buffer"], result: "i32" },
} as const;

let kernel32: Deno.DynamicLibrary<typeof KERNEL32>["symbols"] | null = null;

function windows() {
  kernel32 ??= Deno.dlopen("kernel32.dll", KERNEL32).symbols;
  return kernel32;
}

function mapSection(handle: number, length: number, writable: boolean): Uint8Array {
  const access = writable ? FILE_MAP_WRITE : FILE_MAP_READ;
  const section = Deno.UnsafePointer.create(BigInt(handle));

  // A length past the section's end fails here, which stands in for the fd's size check.
  const at = windows().MapViewOfFile(section, access, 0, 0, BigInt(length));
  if (at === null) {
    throw new Error(`MapViewOfFile of handle ${handle} failed: error ${windows().GetLastError()}`);
  }
  return new Uint8Array(Deno.UnsafePointerView.getArrayBuffer(at, length));
}

// ── Both ──

function map(block: Lent, length: number, writable: boolean): Uint8Array {
  return WINDOWS ? mapSection(block, length, writable) : mapFd(block, length, writable);
}

export function mapFrames(block: Lent, length: number): Uint8Array {
  return map(block, length, true);
}

/** rox seals the cover against writes on Linux, so a writable mapping would fail. */
export function mapCover(block: Lent, length: number): Uint8Array {
  return map(block, length, false);
}

export function mapSpectrum(block: Lent, length: number): Uint8Array {
  return map(block, length, false);
}

const timespec = new BigInt64Array(2);
const counter = new BigInt64Array(1);
let frequency = 0n;

export function monotonicNs(): bigint {
  if (WINDOWS) {
    if (frequency === 0n) {
      const rate = new BigInt64Array(1);
      windows().QueryPerformanceFrequency(rate);
      frequency = rate[0];
    }

    windows().QueryPerformanceCounter(counter);
    const ticks = counter[0];
    return (ticks / frequency) * 1_000_000_000n + ((ticks % frequency) * 1_000_000_000n) / frequency;
  }

  symbols().clock_gettime(os().clockMonotonic, timespec);
  return timespec[0] * 1_000_000_000n + timespec[1];
}
