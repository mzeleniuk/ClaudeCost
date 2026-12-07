import { footerLines } from "../model/footer.ts";
import { base } from "../state.ts";

// The footer does not depend on the filters.
export function Footer() {
  return (
    <footer class="foot" id="foot">
      {footerLines(base).map((text) => (
        <p key={text}>{text}</p>
      ))}
    </footer>
  );
}
