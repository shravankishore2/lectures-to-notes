// $Ax$, but not the money in "$5 and $10": no space just inside either dollar sign, no digit after the closing one.
const MATHS = /\$([^\s$](?:[^$\n]{0,58}[^\s$])?)\$(?!\d)/;

/** Gemini writes inline maths as $Ax$. Show it in italics instead of leaving the dollar signs in. */
export default function MathText({ children }) {
  const parts = String(children ?? "").split(MATHS);
  return parts.map((p, i) => (i % 2 ? <i key={i}>{p}</i> : p));
}

/** The same text for places that can't hold italics, such as aria attributes. */
export const plainMaths = (text) => String(text ?? "").split(MATHS).join("");
