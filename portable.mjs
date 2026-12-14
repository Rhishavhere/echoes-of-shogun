import { readFileSync, writeFileSync } from "node:fs";
const html = readFileSync("dist/index.html", "utf8")
  .replace(
    /<script[^>]*src="\.\/(.*?)"><\/script>/,
    (_, p) =>
      '<script type="module">' +
      readFileSync("dist/" + p, "utf8").replaceAll("</script", "<\\/script") +
      "</script>",
  )
  .replace(
    /<link[^>]*href="\.\/(.*?)">/,
    (_, p) => "<style>" + readFileSync("dist/" + p, "utf8") + "</style>",
  );
writeFileSync("dist/Shrine-Duel.html", html);
