// Fork modification: recognize fixed jq projections without running jq or expanding shell values.
import { JQ_MAX_FIELDS, JQ_MAX_FILTER_CHARS, JQ_WHITELIST, MAX_NEST_DEPTH } from "../contracts/constants.ts";

const FORMATTING_FLAGS = [
  "--compact-output", "--raw-output", "--raw-output0", "--join-output", "--ascii-output",
  "--sort-keys", "--color-output", "--monochrome-output", "--unbuffered", "--exit-status", "--tab",
];

export function jqSink(args: readonly string[]): boolean {
  let filter: string | undefined;
  for (const arg of args) {
    if (FORMATTING_FLAGS.includes(arg)) continue;
    if (arg.startsWith("-")) {
      if (arg === "-" || arg === "--") return false;
      for (const flag of arg.slice(1)) if (!"crjaSCMe".includes(flag)) return false;
    } else if (filter === undefined) filter = arg;
    else return false; // another input file, not a filter of stdin alone
  }
  return filter !== undefined && jqWhitelisted(filter);
}

const digit = (c: string): boolean => c >= "0" && c <= "9";
const letter = (c: string): boolean => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";

/** Closed subset, not a byte guarantee: a selected field may itself contain a large value. */
export function jqWhitelisted(filter: string): boolean {
  if (filter.length > JQ_MAX_FILTER_CHARS) return false;
  let i = 0;
  let fields = 0;
  const peek = (): string => filter.charAt(i);
  function space(): void {
    while (i < filter.length && " \t\r\n".includes(peek())) i++;
  }
  function take(token: string): boolean {
    space();
    if (!filter.startsWith(token, i)) return false;
    i += token.length;
    return true;
  }

  // Only JSON strings. jq interpolation (\(...)) is not a JSON escape.
  function quoted(): boolean {
    const start = i;
    if (peek() !== '"') return false;
    i++;
    while (i < filter.length) {
      const c = filter.charAt(i++);
      if (c === "\\") i++;
      if (c === '"') {
        try { JSON.parse(filter.slice(start, i)); return true; }
        catch { return false; }
      }
    }
    return false;
  }
  function key(): boolean {
    if (!letter(peek())) return quoted();
    do { i++; } while (letter(peek()) || digit(peek()));
    return true;
  }
  function integer(): boolean {
    if (peek() === "-") i++;
    if (!digit(peek())) return false;
    while (digit(peek())) i++;
    return true;
  }
  function operand(): boolean {
    space();
    if (peek() === ".") return path();
    if (peek() === '"') return quoted();
    if (peek() === "-" || digit(peek())) return integer();
    return take("true") || take("false") || take("null");
  }

  // One static index per bracket. Empty brackets, slices and recursive descent can fan out.
  function path(): boolean {
    if (!take(JQ_WHITELIST.fieldSep)) return false;
    if (peek() !== "[") {
      if (!key()) return false;
      take("?");
    }
    while (true) {
      if (take("[")) {
        space();
        if (!(quoted() || integer()) || !take("]")) return false;
      } else if (take(".")) {
        if (!key()) return false;
      } else return true;
      take("?");
    }
  }

  function list(depth: number, object: boolean): boolean {
    let afterComma = false;
    do {
      // A top-level container is not itself a field.
      space();
      if ((depth !== 0 || (peek() !== "{" && peek() !== "[")) && ++fields > JQ_MAX_FIELDS) return false;
      if (object) {
        if (!key()) return false;
        if (!take(":")) continue; // {status, version}
      }
      if (!expression(depth, afterComma)) return false;
      afterComma = !object;
    } while (take(","));
    return true;
  }

  function expression(depth: number, afterComma = false): boolean {
    if (depth > MAX_NEST_DEPTH) return false;
    if (take("{")) return list(depth + 1, true) && take("}");
    if (take("[")) return list(depth + 1, false) && take("]");
    if (take("(")) return expression(depth + 1) && take(")");
    if (take(JQ_WHITELIST.length)) return true;
    if (peek() === "." && filter.charAt(i + 1) !== ".") {
      const start = i;
      const selected = path();
      if (!selected && i !== start + 1) return false;
      if (take("|")) {
        // In jq, comma binds tighter than pipe: `.a,.b | .c,.d` yields four results.
        // After a comma allow only a terminal length, or put the pipe in parentheses.
        if (afterComma) {
          if (!take(JQ_WHITELIST.length)) return false;
          space();
          return peek() !== ",";
        }
        return selected ? expression(depth + 1) : take(JQ_WHITELIST.length);
      }
      if (!selected) return false; // identity copies the whole input
      if (take("==") || take("!=") || take("//")) return operand();
      return true;
    }
    return false;
  }

  if (!list(0, false)) return false;
  space();
  return i === filter.length;
}
