// Iz iste strani naredi samostojen predogled brez strežnika.
import fs from "node:fs";
const d = JSON.stringify(JSON.parse(fs.readFileSync("src/ponudba.json", "utf8"))).replace(/</g, "\\u003c");
fs.writeFileSync("predogled.html", fs.readFileSync("public/index.html", "utf8")
  .replace("<!--PREDOGLED-->", () => `<script>window.PREDOGLED=${d}</script>`));
