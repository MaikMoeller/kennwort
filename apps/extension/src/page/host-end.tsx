/**
 * The host of a page on one line, cut off at its start if it is too long: who owns a host is said
 * at its end, and a page chooses what stands before that (portal.your-bank.example.attacker.test).
 * The line runs right to left, so the ellipsis falls on the left; the host itself stays as it is.
 */
export const HostEnd = (props: { host: string | undefined }) => (
  <span dir="rtl" class="min-w-0 flex-1 truncate text-left font-mono text-xs text-muted-foreground">
    <bdi dir="ltr" translate="no">
      {props.host}
    </bdi>
  </span>
);
