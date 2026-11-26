// ── The only module that knows the OS ──
//
// Mapping rox's shared memory and reading the monotonic clock, through libc
// over Deno's FFI. Linux and macOS take the same path: rox lends the frame
// block as fd 3, then the cover and the spectrum at the fds its environment
// names, and mmap and clock_gettime have the same signatures there. Only the
// library's name and CLOCK_MONOTONIC's number differ. Windows lends a section handle in hello instead, which
// needs MapViewOfFile from kernel32, and that isn't written yet.
//
// FFI is why the launcher grants --allow-ffi, and a program with FFI can do
// anything its user can, so Deno's permissions are no sandbox for this one.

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
    throw new Error(
      `rox-three can't map rox's shared memory on ${Deno.build.os}: Windows lends a section handle that needs MapViewOfFile, which this host doesn't have yet`,
    );
  }
  return found;
}

function symbols() {
  libc ??= Deno.dlopen(os().library, SYMBOLS).symbols;
  return libc;
}

/** The fd's file size, read by seeking to its end. */
function fileSize(fd: number): number {
  return Number(symbols().lseek(fd, 0n, SEEK_END));
}

function map(fd: number, length: number, writable: boolean): Uint8Array {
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

/** The frame block, read and write. */
export function mapFrames(fd: number, length: number): Uint8Array {
  return map(fd, length, true);
}

/**
 * The cover block, read only. rox seals it against writes on Linux, so a
 * writable mapping would fail anyway. Writing into the view this returns
 * faults the process.
 */
export function mapCover(fd: number, length: number): Uint8Array {
  return map(fd, length, false);
}

/** The spectrum block, read only, on the cover's terms: rox seals it against writes too. */
export function mapSpectrum(fd: number, length: number): Uint8Array {
  return map(fd, length, false);
}

const timespec = new BigInt64Array(2);

/** CLOCK_MONOTONIC in nanoseconds, the clock the guide asks for a frame's stamp. */
export function monotonicNs(): bigint {
  symbols().clock_gettime(os().clockMonotonic, timespec);
  return timespec[0] * 1_000_000_000n + timespec[1];
}
