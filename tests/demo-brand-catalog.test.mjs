import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { clients, demoTemplates, palettes, parseDemoSelection, selectDemoClients } from "../scripts/demo-registry.mjs";

test("shared demo registry contains two distinct brands for every starter", () => {
  assert.equal(clients.length, 12);
  for (const template of demoTemplates) {
    const starterClients = clients.filter((client) => client.template === template);
    assert.equal(starterClients.length, 2, `${template} should have two registered demos`);
  }
  assert.equal(new Set(clients.map((client) => client.slug)).size, clients.length);
  assert.equal(new Set(clients.map((client) => client.name)).size, clients.length);
  const primaryColors = clients.map((client) => palettes[client.key].primary.toLowerCase());
  assert.equal(new Set(primaryColors).size, clients.length);
});

test("demo selection supports targeted starter and client subsets and rejects typos", () => {
  assert.deepEqual(selectDemoClients({ template: "cafe" }).map((client) => client.template), ["cafe", "cafe"]);
  assert.deepEqual(selectDemoClients({ slugs: ["harvest-market-demo"] }).map((client) => client.slug), ["harvest-market-demo"]);
  assert.deepEqual(parseDemoSelection(["--template", "furniture"]), {
    demo: true,
    slugs: [],
    template: "furniture"
  });
  assert.throws(() => selectDemoClients({ template: "cafee" }), /Unknown demo starter/);
  assert.throws(() => selectDemoClients({ slugs: ["not-registered"] }), /Unknown demo client/);
  assert.throws(() => parseDemoSelection(["--template"]), /requires a value/);
});

test("demo generation and verification consume the shared registry instead of duplicating identities", () => {
  const generator = fs.readFileSync(new URL("../scripts/generate-demo-clients.mjs", import.meta.url), "utf8");
  const verifier = fs.readFileSync(new URL("../scripts/verify-demo-clients.mjs", import.meta.url), "utf8");
  for (const client of clients) {
    assert.ok(!generator.includes(client.slug), `generator must not duplicate ${client.slug}`);
    assert.ok(!verifier.includes(client.slug), `verifier must not duplicate ${client.slug}`);
  }
  assert.match(generator, /from "\.\/demo-registry\.mjs"/);
  assert.match(verifier, /from "\.\/demo-registry\.mjs"/);
});

test("each registered demo has a matching homepage art direction class", () => {
  const renderer = fs.readFileSync(new URL("../src/components/client/ClientProjectHome.js", import.meta.url), "utf8");
  const artDirection = fs.readFileSync(new URL("../src/components/client/ClientProjectHomeArtDirection.css", import.meta.url), "utf8");
  assert.ok(renderer.includes("client-project-brand-${slug}"), "homepage renderer must attach a slug-specific brand class");
  for (const client of clients) {
    assert.ok(artDirection.includes(".client-project-brand-" + client.slug), "missing brand art direction for " + client.slug);
  }
});

test("demo About and Gallery sections use varied catalog photography instead of repeating the hero", () => {
  const generator = fs.readFileSync(new URL("../scripts/generate-demo-clients.mjs", import.meta.url), "utf8");
  assert.match(generator, /galleryImages:client\.products\.map\(\(item\)=>item\.image\)\.join\("\\n"\)/);
});
