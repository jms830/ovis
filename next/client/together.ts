/**
 * Tells the first of what comes in one breath at once, and what comes behind it together. Each telling is a drawing, and while
 * another one waits React takes more than fifty of them in a row for one without end, and draws nothing any more.
 */
export function together(tell: () => void): () => void {
  let breath: ReturnType<typeof setTimeout> | undefined, more = false;
  const come = (): void => {
    if (breath !== undefined) { more = true; return; }
    breath = setTimeout(() => {
      breath = undefined;
      if (more) { more = false; come(); }
    });
    tell();
  };
  return come;
}
