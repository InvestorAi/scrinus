/*
 * mock-ndi.c — a TEST-ONLY stand-in for the NDI runtime library.
 *
 * Implements the small slice of the public NDI C ABI that Scrinus
 * binds to (find / recv / send) with an in-process registry: a
 * sender publishes frames under a name, the finder lists senders
 * as sources, and a receiver captures the sender's latest frame.
 * It exists so the production FFI declarations (ndi/libndi.js) and
 * the NDI service can be proven end-to-end — struct layout, stride
 * handling, capture/free discipline, pixel content — on a machine
 * with no NDI runtime installed. It is NOT the NDI runtime, speaks
 * no network protocol, and is never shipped (this directory is
 * outside the packaged file set).
 */

#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  const char *p_ndi_name;
  const char *p_url_address;
} NDIlib_source_t;

typedef struct {
  bool show_local_sources;
  const char *p_groups;
  const char *p_extra_ips;
} NDIlib_find_create_t;

typedef struct {
  NDIlib_source_t source_to_connect_to;
  int color_format;
  int recv_bandwidth;
  bool allow_video_fields;
  const char *p_ndi_recv_name;
} NDIlib_recv_create_v3_t;

typedef struct {
  const char *p_ndi_name;
  const char *p_groups;
  bool clock_video;
  bool clock_audio;
} NDIlib_send_create_t;

typedef struct {
  int xres;
  int yres;
  uint32_t FourCC;
  int frame_rate_N;
  int frame_rate_D;
  float picture_aspect_ratio;
  int frame_format_type;
  int64_t timecode;
  uint8_t *p_data;
  int line_stride_in_bytes;
  const char *p_metadata;
  int64_t timestamp;
} NDIlib_video_frame_v2_t;

#define MAX_SENDERS 8
#define NAME_LEN 128

typedef struct {
  char name[NAME_LEN];
  char url[64];
  uint8_t *frame; /* owned copy of the latest frame (BGRA) */
  int width;
  int height;
  int stride;
  uint64_t counter; /* increments per sent frame */
} mock_sender_t;

static mock_sender_t g_senders[MAX_SENDERS];
static int g_sender_count = 0;
static NDIlib_source_t g_sources[MAX_SENDERS];

static mock_sender_t *find_sender(const char *name) {
  for (int i = 0; i < g_sender_count; i++) {
    if (strcmp(g_senders[i].name, name) == 0) return &g_senders[i];
  }
  return NULL;
}

bool NDIlib_initialize(void) { return true; }
void NDIlib_destroy(void) {}
const char *NDIlib_version(void) { return "6.0.1.0-mock"; }

void *NDIlib_find_create_v2(const NDIlib_find_create_t *settings) {
  (void)settings;
  return (void *)(uintptr_t)0xF1;
}

void NDIlib_find_destroy(void *inst) { (void)inst; }

bool NDIlib_find_wait_for_sources(void *inst, uint32_t timeout_in_ms) {
  (void)inst;
  (void)timeout_in_ms;
  return g_sender_count > 0;
}

const NDIlib_source_t *NDIlib_find_get_current_sources(void *inst, uint32_t *p_no_sources) {
  (void)inst;
  for (int i = 0; i < g_sender_count; i++) {
    g_sources[i].p_ndi_name = g_senders[i].name;
    g_sources[i].p_url_address = g_senders[i].url;
  }
  *p_no_sources = (uint32_t)g_sender_count;
  return g_sources;
}

typedef struct {
  mock_sender_t *sender;
  uint64_t delivered; /* last frame counter handed out */
} mock_recv_t;

void *NDIlib_recv_create_v3(const NDIlib_recv_create_v3_t *settings) {
  if (!settings || !settings->source_to_connect_to.p_ndi_name) return NULL;
  mock_sender_t *sender = find_sender(settings->source_to_connect_to.p_ndi_name);
  if (!sender) return NULL;
  mock_recv_t *recv = (mock_recv_t *)calloc(1, sizeof(mock_recv_t));
  recv->sender = sender;
  recv->delivered = 0;
  return recv;
}

void NDIlib_recv_destroy(void *inst) { free(inst); }

int NDIlib_recv_capture_v3(void *inst, NDIlib_video_frame_v2_t *p_video,
                           void *p_audio, void *p_metadata, uint32_t timeout_in_ms) {
  (void)p_audio;
  (void)p_metadata;
  (void)timeout_in_ms;
  mock_recv_t *recv = (mock_recv_t *)inst;
  if (!recv || !recv->sender) return 4; /* error */
  mock_sender_t *sender = recv->sender;
  if (!sender->frame || sender->counter == recv->delivered) return 0; /* none */
  size_t bytes = (size_t)sender->stride * (size_t)sender->height;
  uint8_t *copy = (uint8_t *)malloc(bytes);
  memcpy(copy, sender->frame, bytes);
  p_video->xres = sender->width;
  p_video->yres = sender->height;
  p_video->FourCC = 0x41524742; /* 'BGRA' */
  p_video->frame_rate_N = 30;
  p_video->frame_rate_D = 1;
  p_video->picture_aspect_ratio = (float)sender->width / (float)sender->height;
  p_video->frame_format_type = 1;
  p_video->timecode = 0;
  p_video->p_data = copy;
  p_video->line_stride_in_bytes = sender->stride;
  p_video->p_metadata = NULL;
  p_video->timestamp = 0;
  recv->delivered = sender->counter;
  return 1; /* video */
}

void NDIlib_recv_free_video_v2(void *inst, const NDIlib_video_frame_v2_t *p_video) {
  (void)inst;
  if (p_video) free(p_video->p_data);
}

typedef struct {
  mock_sender_t *sender;
} mock_send_t;

void *NDIlib_send_create(const NDIlib_send_create_t *settings) {
  if (!settings || !settings->p_ndi_name) return NULL;
  mock_sender_t *sender = find_sender(settings->p_ndi_name);
  if (!sender) {
    if (g_sender_count >= MAX_SENDERS) return NULL;
    sender = &g_senders[g_sender_count++];
    memset(sender, 0, sizeof(*sender));
    strncpy(sender->name, settings->p_ndi_name, NAME_LEN - 1);
    strncpy(sender->url, "127.0.0.1:5961", sizeof(sender->url) - 1);
  }
  mock_send_t *send = (mock_send_t *)calloc(1, sizeof(mock_send_t));
  send->sender = sender;
  return send;
}

void NDIlib_send_destroy(void *inst) { free(inst); }

void NDIlib_send_send_video_v2(void *inst, const NDIlib_video_frame_v2_t *p_video) {
  mock_send_t *send = (mock_send_t *)inst;
  if (!send || !send->sender || !p_video || !p_video->p_data) return;
  mock_sender_t *sender = send->sender;
  size_t bytes = (size_t)p_video->line_stride_in_bytes * (size_t)p_video->yres;
  uint8_t *copy = (uint8_t *)malloc(bytes);
  memcpy(copy, p_video->p_data, bytes);
  free(sender->frame);
  sender->frame = copy;
  sender->width = p_video->xres;
  sender->height = p_video->yres;
  sender->stride = p_video->line_stride_in_bytes;
  sender->counter++;
}
