import fs from "node:fs";
import path from "node:path";

/**
 * Master Studio fallback for routes that are materialized into standalone
 * customer projects. createClientProjectCopy replaces this module in each
 * exported website with the customer-project JSON reader.
 */
export function readClientConfig() {
  const file = path.join(process.cwd(), "src", "config", "client-project.json");
  if (!fs.existsSync(file)) {
    return {
      template: "",
      slug: "",
      brand: { name: "Client website" },
      business: {},
      contact: {},
      theme: {},
      products: [],
      integrations: {}
    };
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
