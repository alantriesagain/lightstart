/*
 * A small host executable around the image decoder, run by the node stand-in
 * so tests under node get the decoder's native results. A fourth argument,
 * "reserve", holds 8 GB of address space first, as an app's runtime does.
 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>

int image_decode_stdout(const char *path_text, size_t path_len, int max_w, int max_h);

int main(int argc, char **argv) {
  if (argc == 5 && strcmp(argv[4], "reserve") == 0) {
    void *held = mmap(NULL, 8ULL * 1024ULL * 1024ULL * 1024ULL, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
    if (held == MAP_FAILED) {
      fprintf(stderr, "cannot reserve\n");
      return 1;
    }
  } else if (argc != 4) {
    fprintf(stderr, "not an image we read\n");
    return 1;
  }
  char *end = NULL;
  long width = strtol(argv[2], &end, 10);
  if (end == argv[2] || *end != '\0') return 1;
  long height = strtol(argv[3], &end, 10);
  if (end == argv[3] || *end != '\0') return 1;
  return image_decode_stdout(argv[1], strlen(argv[1]), (int)width, (int)height);
}
