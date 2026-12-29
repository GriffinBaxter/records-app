import { runValidation } from "../server/validate-json.js";

process.exitCode = runValidation(process.argv.slice(2));
