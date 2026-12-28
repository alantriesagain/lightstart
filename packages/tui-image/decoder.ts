/**
 * @file The run mode a decoder child process calls: the C decoder writes the
 * header and RGBA bytes to stdout, or a short message to stderr and exits 1.
 * Bound by native/ffi.json; under node the test stand-in runs the host
 * executable built from the same C function.
 */

declare function image_decode_stdout(path: string, maxWidth: number, maxHeight: number): number;

/**
 * Decode `path`, scaled to fit `maxWidth` by `maxHeight` pixels, writing the
 * RGBA image to stdout; on failure write a message to stderr and exit 1.
 */
export const runDecoder = (path: string, maxWidth: number, maxHeight: number): void => {
  const code = image_decode_stdout(path, maxWidth, maxHeight);
  if (code !== 0) process.exit(1);
};
