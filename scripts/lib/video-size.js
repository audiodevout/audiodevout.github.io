/**
 * video-size.js — display size of an MP4 / MOV video, rotation included.
 * Reads the moov box only (no ffprobe needed). Phone clips are often stored
 * landscape with a 90° rotation flag; this returns the size as it is shown.
 */
"use strict";

var fs = require("fs");

function readAt(fd, pos, len) {
  var buf = Buffer.alloc(len);
  var n = fs.readSync(fd, buf, 0, len, pos);
  return buf.subarray(0, n);
}

/* Walk top-level boxes to find moov (may sit at the start or the end) */
function findMoov(fd, fileSize) {
  var pos = 0;
  while (pos + 8 <= fileSize) {
    var h = readAt(fd, pos, 16);
    if (h.length < 8) return null;
    var size = h.readUInt32BE(0);
    var type = h.toString("ascii", 4, 8);
    var header = 8;
    if (size === 1) {
      size = Number(h.readBigUInt64BE(8));
      header = 16;
    } else if (size === 0) {
      size = fileSize - pos;
    }
    if (size < header) return null;
    if (type === "moov") return readAt(fd, pos + header, size - header);
    pos += size;
  }
  return null;
}

function children(buf, start, end, cb) {
  var pos = start;
  while (pos + 8 <= end) {
    var size = buf.readUInt32BE(pos);
    var type = buf.toString("ascii", pos + 4, pos + 8);
    if (size < 8 || pos + size > end) return;
    if (cb(type, pos + 8, pos + size) === false) return;
    pos += size;
  }
}

/* tkhd: version, flags, times, matrix (a b u / c d v / x y w), width, height (16.16) */
function readTkhd(buf, start) {
  var version = buf[start];
  var off = start + 4 + (version === 1 ? 32 : 20); /* times + track id + reserved + duration */
  off += 8 + 2 + 2 + 2 + 2; /* reserved, layer, alt group, volume, reserved */
  var a = buf.readInt32BE(off) / 65536;
  var b = buf.readInt32BE(off + 4) / 65536;
  var w = buf.readUInt32BE(off + 36) / 65536;
  var h = buf.readUInt32BE(off + 40) / 65536;
  var rotated = Math.abs(a) < 0.5 && Math.abs(b) > 0.5; /* 90° or 270° */
  return rotated ? [Math.round(h), Math.round(w)] : [Math.round(w), Math.round(h)];
}

/** @returns {[number, number] | null} [width, height] as displayed */
function videoSize(filePath) {
  var fd;
  try {
    fd = fs.openSync(filePath, "r");
    var moov = findMoov(fd, fs.fstatSync(fd).size);
    if (!moov) return null;
    var found = null;
    children(moov, 0, moov.length, function (type, s, e) {
      if (type !== "trak") return;
      children(moov, s, e, function (t, s2) {
        if (t !== "tkhd") return;
        var dims = readTkhd(moov, s2);
        if (dims[0] > 0 && dims[1] > 0) found = dims; /* audio tracks report 0×0 */
        return false;
      });
      if (found) return false;
    });
    return found;
  } catch (e) {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

module.exports = videoSize;
