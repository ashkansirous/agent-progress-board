// Regenerates the sections table in docs/design/README.md from the h1 to h3
// headings of each artboard file, in the order canvas.json gives.
// Run: node scripts/design-sections.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DESIGN_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "design");
const README = join(DESIGN_DIR, "README.md");
const TABLE_HEAD = "| File | Artboard | Size | Section | Line |";
const TABLE_RULE = "| --- | --- | --- | --- | --- |";
const HEADING = /<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/g;

const cell = (text) => text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");

function lineOf(source, index) {
  return source.slice(0, index).split("\n").length;
}

function rowsOfFile(file, board) {
  const source = readFileSync(join(DESIGN_DIR, file), "utf8");
  const size = `${board.w}x${board.h}`;
  const rows = [];
  for (const match of source.matchAll(HEADING)) {
    const section = `${match[1]}: ${cell(match[2])}`;
    rows.push(`| ${file} | ${cell(board.title ?? file)} | ${size} | ${section} | ${lineOf(source, match.index)} |`);
  }
  return rows;
}

function tableOf(canvas) {
  const rows = canvas.order.flatMap((file) => rowsOfFile(file, canvas.boards[file]));
  return [TABLE_HEAD, TABLE_RULE, ...rows];
}

function withTable(readme, table) {
  const eol = readme.includes("\r\n") ? "\r\n" : "\n";
  const lines = readme.split(/\r?\n/);
  const start = lines.indexOf(TABLE_HEAD);
  if (start < 0) throw new Error("README.md has no sections table header");
  let end = start;
  while (end < lines.length && lines[end].startsWith("|")) end += 1;
  return [...lines.slice(0, start), ...table, ...lines.slice(end)].join(eol);
}

const canvas = JSON.parse(readFileSync(join(DESIGN_DIR, "canvas.json"), "utf8"));
writeFileSync(README, withTable(readFileSync(README, "utf8"), tableOf(canvas)));
