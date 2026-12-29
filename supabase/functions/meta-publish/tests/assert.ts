// The four checks the tests use, written out so running them downloads nothing.
const show = (v: unknown) => JSON.stringify(v, (_, x) => x === undefined ? "(undefined)" : x, 1);

export function assert(value: unknown, message = "expected a true value"): asserts value {
  if (!value) throw new Error(message);
}
/** Plain data only, which is all the tests compare. Object key order counts. */
export function assertEquals(got: unknown, want: unknown, message = "") {
  if (show(got) !== show(want)) throw new Error(`${message}\ngot  ${show(got)}\nwant ${show(want)}`);
}
export function assertMatch(got: string, want: RegExp) {
  if (!want.test(got)) throw new Error(`${got} does not match ${want}`);
}
export function assertStringIncludes(got: string, want: string) {
  if (!got.includes(want)) throw new Error(`${got} does not include ${want}`);
}
