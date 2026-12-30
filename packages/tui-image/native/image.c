/*
 * Decode a PNG, JPEG, GIF (first frame) or BMP file into RGBA and write it
 * to stdout with a header line of scaled and original dimensions. Untrusted
 * input never reaches the decoder without file and dimension limits, and the
 * process is capped in CPU time and, on Linux, address space.
 */

#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_ONLY_JPEG
#define STBI_ONLY_GIF
#define STBI_ONLY_BMP
#define STBI_NO_HDR
#define STBI_NO_LINEAR
#define STBI_NO_STDIO
#include "vendor/stb_image.h"

#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <unistd.h>

#define MAX_FILE_BYTES (32ULL * 1024ULL * 1024ULL)
#define MAX_PIXELS (64000000ULL)
#define MAX_CPU_SECONDS 5
#define DECODE_BYTES (1024ULL * 1024ULL * 1024ULL)

typedef struct {
  int width;
  int height;
  int original_width;
  int original_height;
  unsigned char *rgba;
} decoded_image;

static void free_decoded(decoded_image *image) {
  if (image->rgba != NULL) free(image->rgba);
  image->rgba = NULL;
}

static int read_file(const char *path, unsigned char **out, size_t *out_len, const char **error) {
  /* Nonblocking, so a named pipe is refused below rather than waited for. */
  int fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
  if (fd < 0) {
    *error = "not found";
    return 0;
  }
  struct stat st;
  if (fstat(fd, &st) != 0) {
    close(fd);
    *error = "not found";
    return 0;
  }
  if (!S_ISREG(st.st_mode)) {
    close(fd);
    *error = "not an image we read";
    return 0;
  }
  if (st.st_size < 0 || (uint64_t)st.st_size > MAX_FILE_BYTES) {
    close(fd);
    *error = "too large";
    return 0;
  }
  size_t size = (size_t)st.st_size;
  if (size == 0) {
    close(fd);
    *error = "not an image we read";
    return 0;
  }
  unsigned char *data = (unsigned char *)malloc(size);
  if (data == NULL) {
    close(fd);
    *error = "too large";
    return 0;
  }
  size_t done = 0;
  while (done < size) {
    ssize_t n = read(fd, data + done, size - done);
    if (n < 0) {
      if (errno == EINTR) continue;
      free(data);
      close(fd);
      *error = "not found";
      return 0;
    }
    if (n == 0) break;
    done += (size_t)n;
  }
  close(fd);
  if (done != size) {
    free(data);
    *error = "not an image we read";
    return 0;
  }
  *out = data;
  *out_len = size;
  return 1;
}

#if defined(__linux__)
/* The address space the process holds already, 0 when it cannot be read. */
static uint64_t address_space(void) {
  FILE *f = fopen("/proc/self/statm", "r");
  if (f == NULL) return 0;
  unsigned long long pages = 0;
  int read = fscanf(f, "%llu", &pages);
  fclose(f);
  long page = sysconf(_SC_PAGESIZE);
  return read == 1 && page > 0 ? (uint64_t)pages * (uint64_t)page : 0;
}
#endif

static void limit_process(void) {
  struct rlimit cpu;
  cpu.rlim_cur = MAX_CPU_SECONDS;
  cpu.rlim_max = MAX_CPU_SECONDS;
  setrlimit(RLIMIT_CPU, &cpu);
#if defined(__linux__)
  /* On top of what is held: an app's runtime reserves many gigabytes for its heap at the start. */
  uint64_t held = address_space();
  if (held > 0) {
    struct rlimit as;
    as.rlim_cur = held + DECODE_BYTES;
    as.rlim_max = held + DECODE_BYTES;
    setrlimit(RLIMIT_AS, &as);
  }
#endif
}

static uint64_t overlap(uint64_t a0, uint64_t a1, uint64_t b0, uint64_t b1) {
  uint64_t start = a0 > b0 ? a0 : b0;
  uint64_t end = a1 < b1 ? a1 : b1;
  return end > start ? end - start : 0;
}

static unsigned char *scale_rgba(const unsigned char *src, int sw, int sh, int tw, int th) {
  size_t out_bytes = (size_t)tw * (size_t)th * 4;
  unsigned char *out = (unsigned char *)malloc(out_bytes);
  if (out == NULL) return NULL;
  if (tw == sw && th == sh) {
    memcpy(out, src, out_bytes);
    return out;
  }
  uint64_t total = (uint64_t)sw * (uint64_t)sh;
  uint64_t *acc = (uint64_t *)malloc((size_t)tw * 4 * sizeof(uint64_t));
  if (acc == NULL) {
    free(out);
    return NULL;
  }
  for (int ty = 0; ty < th; ty++) {
    memset(acc, 0, (size_t)tw * 4 * sizeof(uint64_t));
    uint64_t ty0 = (uint64_t)ty * (uint64_t)sh;
    uint64_t ty1 = (uint64_t)(ty + 1) * (uint64_t)sh;
    int sy0 = (int)(ty0 / (uint64_t)th);
    int sy1 = (int)((ty1 + (uint64_t)th - 1) / (uint64_t)th);
    if (sy1 > sh) sy1 = sh;
    for (int sy = sy0; sy < sy1; sy++) {
      uint64_t sy0u = (uint64_t)sy * (uint64_t)th;
      uint64_t sy1u = (uint64_t)(sy + 1) * (uint64_t)th;
      uint64_t wy = overlap(ty0, ty1, sy0u, sy1u);
      if (wy == 0) continue;
      const unsigned char *row = src + (size_t)sy * (size_t)sw * 4;
      for (int tx = 0; tx < tw; tx++) {
        uint64_t tx0 = (uint64_t)tx * (uint64_t)sw;
        uint64_t tx1 = (uint64_t)(tx + 1) * (uint64_t)sw;
        int sx0 = (int)(tx0 / (uint64_t)tw);
        int sx1 = (int)((tx1 + (uint64_t)tw - 1) / (uint64_t)tw);
        if (sx1 > sw) sx1 = sw;
        uint64_t sr = 0;
        uint64_t sg = 0;
        uint64_t sb = 0;
        uint64_t sa = 0;
        for (int sx = sx0; sx < sx1; sx++) {
          uint64_t sx0u = (uint64_t)sx * (uint64_t)tw;
          uint64_t sx1u = (uint64_t)(sx + 1) * (uint64_t)tw;
          uint64_t wx = overlap(tx0, tx1, sx0u, sx1u);
          if (wx == 0) continue;
          const unsigned char *p = row + (size_t)sx * 4;
          uint64_t a = p[3];
          uint64_t wa = a * wx;
          sr += (uint64_t)p[0] * wa;
          sg += (uint64_t)p[1] * wa;
          sb += (uint64_t)p[2] * wa;
          sa += wa;
        }
        acc[tx * 4 + 0] += sr * wy;
        acc[tx * 4 + 1] += sg * wy;
        acc[tx * 4 + 2] += sb * wy;
        acc[tx * 4 + 3] += sa * wy;
      }
    }
    unsigned char *dst = out + (size_t)ty * (size_t)tw * 4;
    for (int tx = 0; tx < tw; tx++) {
      uint64_t wa = acc[tx * 4 + 3];
      uint64_t wr = acc[tx * 4 + 0];
      uint64_t wg = acc[tx * 4 + 1];
      uint64_t wb = acc[tx * 4 + 2];
      uint64_t oa = (wa + total / 2) / total;
      unsigned char *p = dst + (size_t)tx * 4;
      p[3] = (unsigned char)(oa > 255 ? 255 : oa);
      if (wa == 0) {
        p[0] = 0;
        p[1] = 0;
        p[2] = 0;
      } else {
        uint64_t orr = (wr + wa / 2) / wa;
        uint64_t og = (wg + wa / 2) / wa;
        uint64_t ob = (wb + wa / 2) / wa;
        p[0] = (unsigned char)(orr > 255 ? 255 : orr);
        p[1] = (unsigned char)(og > 255 ? 255 : og);
        p[2] = (unsigned char)(ob > 255 ? 255 : ob);
      }
    }
  }
  free(acc);
  return out;
}

static int decode_image(const char *path, int max_w, int max_h, decoded_image *result, const char **error) {
  result->rgba = NULL;
  result->width = 0;
  result->height = 0;
  result->original_width = 0;
  result->original_height = 0;
  unsigned char *data = NULL;
  size_t size = 0;
  if (!read_file(path, &data, &size, error)) return 0;
  if (size > (size_t)0x7fffffff) {
    free(data);
    *error = "too large";
    return 0;
  }
  if (size >= 24 && data[0] == 0x89 && data[1] == 'P' && data[2] == 'N' && data[3] == 'G' && data[12] == 'I' && data[13] == 'H' && data[14] == 'D' && data[15] == 'R') {
    uint64_t pw = ((uint64_t)data[16] << 24) | ((uint64_t)data[17] << 16) | ((uint64_t)data[18] << 8) | data[19];
    uint64_t ph = ((uint64_t)data[20] << 24) | ((uint64_t)data[21] << 16) | ((uint64_t)data[22] << 8) | data[23];
    if (pw > 0 && ph > 0 && (pw > MAX_PIXELS || ph > MAX_PIXELS || pw * ph > MAX_PIXELS)) {
      free(data);
      *error = "too large";
      return 0;
    }
  }
  int ow = 0;
  int oh = 0;
  int comp = 0;
  if (!stbi_info_from_memory(data, (int)size, &ow, &oh, &comp) || ow <= 0 || oh <= 0) {
    free(data);
    *error = "not an image we read";
    return 0;
  }
  if ((uint64_t)ow * (uint64_t)oh > MAX_PIXELS) {
    free(data);
    *error = "too large";
    return 0;
  }
  if (max_w < 1) max_w = 1;
  if (max_h < 1) max_h = 1;
  int tw = ow;
  int th = oh;
  if (ow > max_w || oh > max_h) {
    if ((uint64_t)max_w * (uint64_t)oh <= (uint64_t)max_h * (uint64_t)ow) {
      tw = max_w;
      uint64_t v = ((uint64_t)oh * (uint64_t)max_w + (uint64_t)ow / 2) / (uint64_t)ow;
      if (v < 1) v = 1;
      if (v > (uint64_t)max_h) v = (uint64_t)max_h;
      th = (int)v;
    } else {
      th = max_h;
      uint64_t v = ((uint64_t)ow * (uint64_t)max_h + (uint64_t)oh / 2) / (uint64_t)oh;
      if (v < 1) v = 1;
      if (v > (uint64_t)max_w) v = (uint64_t)max_w;
      tw = (int)v;
    }
  }
  if ((uint64_t)tw * (uint64_t)th > MAX_PIXELS || (uint64_t)tw * (uint64_t)th * 4 > (uint64_t)((size_t)-1)) {
    free(data);
    *error = "too large";
    return 0;
  }
  limit_process();
  int loaded_w = 0;
  int loaded_h = 0;
  int loaded_comp = 0;
  unsigned char *loaded = stbi_load_from_memory(data, (int)size, &loaded_w, &loaded_h, &loaded_comp, 4);
  free(data);
  if (loaded == NULL || loaded_w <= 0 || loaded_h <= 0) {
    if (loaded != NULL) stbi_image_free(loaded);
    *error = "not an image we read";
    return 0;
  }
  ow = loaded_w;
  oh = loaded_h;
  tw = ow;
  th = oh;
  if (ow > max_w || oh > max_h) {
    if ((uint64_t)max_w * (uint64_t)oh <= (uint64_t)max_h * (uint64_t)ow) {
      tw = max_w;
      uint64_t v = ((uint64_t)oh * (uint64_t)max_w + (uint64_t)ow / 2) / (uint64_t)ow;
      if (v < 1) v = 1;
      if (v > (uint64_t)max_h) v = (uint64_t)max_h;
      th = (int)v;
    } else {
      th = max_h;
      uint64_t v = ((uint64_t)ow * (uint64_t)max_h + (uint64_t)oh / 2) / (uint64_t)oh;
      if (v < 1) v = 1;
      if (v > (uint64_t)max_w) v = (uint64_t)max_w;
      tw = (int)v;
    }
  }
  unsigned char *scaled = scale_rgba(loaded, loaded_w, loaded_h, tw, th);
  stbi_image_free(loaded);
  if (scaled == NULL) {
    *error = "too large";
    return 0;
  }
  result->rgba = scaled;
  result->width = tw;
  result->height = th;
  result->original_width = ow;
  result->original_height = oh;
  return 1;
}

/* The path comes as the compiler passes a string: its bytes and their count. */
int image_decode_stdout(const char *path_text, size_t path_len, int max_w, int max_h) {
  decoded_image image;
  const char *error = "not an image we read";
  char *path = malloc(path_len + 1);
  if (path == NULL) {
    fprintf(stderr, "%s\n", error);
    fflush(stderr);
    return 1;
  }
  memcpy(path, path_text, path_len);
  path[path_len] = '\0';
  int decoded = decode_image(path, max_w, max_h, &image, &error);
  free(path);
  if (!decoded) {
    fprintf(stderr, "%s\n", error);
    fflush(stderr);
    return 1;
  }
  size_t bytes = (size_t)image.width * (size_t)image.height * 4;
  if (fprintf(stdout, "%d %d %d %d\n", image.width, image.height, image.original_width, image.original_height) < 0) {
    free_decoded(&image);
    fprintf(stderr, "not an image we read\n");
    fflush(stderr);
    return 1;
  }
  size_t written = fwrite(image.rgba, 1, bytes, stdout);
  if (written != bytes || fflush(stdout) != 0) {
    free_decoded(&image);
    fprintf(stderr, "not an image we read\n");
    fflush(stderr);
    return 1;
  }
  free_decoded(&image);
  return 0;
}
