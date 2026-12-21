/** A question in the cue column and its answer across the line: how this site explains itself. */
export default function QA({ q, children, id }) {
  return (
    <div id={id} className="cornell scroll-mt-6">
      <h2 className="cue pb-1 pt-8 font-text text-[1.3rem] font-bold leading-[1.25] md:pb-8">{q}</h2>
      <div className="note pb-6 pt-1 font-text text-[1.16rem] leading-[1.6] md:pb-8 md:pt-8 [&>p]:max-w-[62ch] [&>p+p]:mt-3">{children}</div>
    </div>
  );
}
