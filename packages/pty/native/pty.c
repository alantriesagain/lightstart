/*
 * A program in a pseudo-terminal. FFI cannot return strings or bytes, so a
 * read writes into the caller's buffer and answers its length, 0 when nothing
 * waits and -1 once the child closed its side. argv and env cross as
 * newline-separated text; cwd and env may be empty, meaning the parent's.
 * Each handle owns one forkpty master, kept non-blocking, and reaps its child
 * with waitpid(WNOHANG) when asked whether it exited.
 */

#define _DEFAULT_SOURCE 1

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>

#if defined(__APPLE__)
#include <util.h>
#else
#include <pty.h>
#endif

typedef struct {
  int master;
  pid_t pid;
  int eof;
  int exited;
  int status;
} pty_handle;

extern char **environ;

static void free_lines(char **lines, int count) {
  if (lines == NULL) return;
  for (int i = 0; i < count; i++) free(lines[i]);
  free(lines);
}

static char **split_lines(const char *text, size_t len, int *out_count) {
  int count = 1;
  for (size_t i = 0; i < len; i++) {
    if (text[i] == '\n') count++;
  }
  char **lines = (char **)calloc((size_t)count + 1, sizeof(char *));
  if (lines == NULL) {
    *out_count = 0;
    return NULL;
  }
  int at = 0;
  size_t start = 0;
  for (size_t i = 0; i <= len; i++) {
    if (i == len || text[i] == '\n') {
      size_t size = i - start;
      char *line = (char *)malloc(size + 1);
      if (line == NULL) {
        free_lines(lines, at);
        *out_count = 0;
        return NULL;
      }
      memcpy(line, text + start, size);
      line[size] = '\0';
      lines[at++] = line;
      start = i + 1;
    }
  }
  *out_count = at;
  return lines;
}

void *pty_spawn(const char *argv_text, size_t argv_len, const char *cwd, size_t cwd_len, const char *env_text, size_t env_len, int cols, int rows) {
  int argc = 0;
  char **args = split_lines(argv_text, argv_len, &argc);
  if (args == NULL || argc == 0 || args[0][0] == '\0') {
    free_lines(args, argc);
    return NULL;
  }
  int envc = 0;
  char **envp = NULL;
  if (env_len > 0) {
    envp = split_lines(env_text, env_len, &envc);
    if (envp == NULL) {
      free_lines(args, argc);
      return NULL;
    }
  }
  char *dir = NULL;
  if (cwd_len > 0) {
    dir = (char *)malloc(cwd_len + 1);
    if (dir == NULL) {
      free_lines(args, argc);
      free_lines(envp, envc);
      return NULL;
    }
    memcpy(dir, cwd, cwd_len);
    dir[cwd_len] = '\0';
  }
  struct winsize ws;
  memset(&ws, 0, sizeof ws);
  ws.ws_col = (unsigned short)(cols > 0 ? cols : 80);
  ws.ws_row = (unsigned short)(rows > 0 ? rows : 24);
  int master = -1;
  pid_t pid = forkpty(&master, NULL, NULL, &ws);
  if (pid < 0) {
    free(dir);
    free_lines(args, argc);
    free_lines(envp, envc);
    return NULL;
  }
  if (pid == 0) {
    if (dir != NULL && chdir(dir) != 0) _exit(127);
    if (envp != NULL) environ = envp;
    execvp(args[0], args);
    _exit(127);
  }
  free(dir);
  free_lines(args, argc);
  free_lines(envp, envc);
  int flags = fcntl(master, F_GETFL, 0);
  if (flags >= 0) fcntl(master, F_SETFL, flags | O_NONBLOCK);
  int fdflags = fcntl(master, F_GETFD, 0);
  if (fdflags >= 0) fcntl(master, F_SETFD, fdflags | FD_CLOEXEC);
  pty_handle *handle = (pty_handle *)calloc(1, sizeof *handle);
  if (handle == NULL) {
    close(master);
    kill(pid, SIGKILL);
    waitpid(pid, NULL, 0);
    return NULL;
  }
  handle->master = master;
  handle->pid = pid;
  handle->eof = 0;
  handle->exited = 0;
  handle->status = 0;
  return handle;
}

int pty_read(void *handle, unsigned char *out, size_t cap) {
  pty_handle *h = (pty_handle *)handle;
  if (h == NULL || h->master < 0 || cap == 0) return 0;
  for (;;) {
    ssize_t n = read(h->master, out, cap);
    if (n > 0) return (int)n;
    if (n == 0) {
      h->eof = 1;
      return -1;
    }
    if (errno == EINTR) continue;
    if (errno == EAGAIN || errno == EWOULDBLOCK) return 0;
    h->eof = 1;
    return -1;
  }
}

int pty_write(void *handle, const char *text, size_t len) {
  pty_handle *h = (pty_handle *)handle;
  if (h == NULL || h->master < 0) return -1;
  size_t written = 0;
  while (written < len) {
    ssize_t n = write(h->master, text + written, len - written);
    if (n > 0) {
      written += (size_t)n;
      continue;
    }
    if (n < 0 && errno == EINTR) continue;
    break;
  }
  return (int)written;
}

int pty_resize(void *handle, int cols, int rows) {
  pty_handle *h = (pty_handle *)handle;
  if (h == NULL || h->master < 0) return -1;
  struct winsize ws;
  memset(&ws, 0, sizeof ws);
  ws.ws_col = (unsigned short)(cols > 0 ? cols : 80);
  ws.ws_row = (unsigned short)(rows > 0 ? rows : 24);
  return ioctl(h->master, TIOCSWINSZ, &ws) == 0 ? 0 : -1;
}

int pty_exited(void *handle) {
  pty_handle *h = (pty_handle *)handle;
  if (h == NULL) return 0;
  if (h->exited) return 1;
  int status = 0;
  pid_t reaped = waitpid(h->pid, &status, WNOHANG);
  if (reaped == h->pid) {
    h->exited = 1;
    h->status = status;
  } else if (reaped < 0 && errno == ECHILD) {
    h->exited = 1;
    h->status = -1;
  }
  return h->exited;
}

int pty_exit_code(void *handle) {
  pty_handle *h = (pty_handle *)handle;
  if (h == NULL || !pty_exited(handle)) return -1;
  if (h->status < 0) return -1;
  if (WIFEXITED(h->status)) return WEXITSTATUS(h->status);
  if (WIFSIGNALED(h->status)) return 128 + WTERMSIG(h->status);
  return -1;
}

int pty_eof(void *handle) {
  pty_handle *h = (pty_handle *)handle;
  return h == NULL || h->eof ? 1 : 0;
}

void pty_kill(void *handle, int sig) {
  pty_handle *h = (pty_handle *)handle;
  if (h == NULL || h->exited) return;
  kill(h->pid, sig);
}

void pty_close(void *handle) {
  pty_handle *h = (pty_handle *)handle;
  if (h == NULL) return;
  if (h->master >= 0) {
    close(h->master);
    h->master = -1;
  }
  if (!h->exited) {
    int status = 0;
    if (waitpid(h->pid, &status, WNOHANG) == h->pid) {
      h->exited = 1;
      h->status = status;
    }
  }
  free(h);
}
