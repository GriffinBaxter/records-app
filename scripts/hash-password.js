import { randomBytes, scryptSync } from "node:crypto";
import { stdin, stdout } from "node:process";

if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
  console.error("Run this command in an interactive terminal.");
  process.exit(1);
}

const password = await new Promise((resolve) => {
  let value = "";
  stdout.write("Password (input hidden): ");
  stdin.setRawMode(true);
  stdin.resume();
  const onData = (chunk) => {
    for (const character of chunk.toString()) {
      if (character === "\u0003") {
        stdin.setRawMode(false);
        process.exit(130);
      }
      if (character === "\r" || character === "\n") {
        stdin.off("data", onData);
        stdin.setRawMode(false);
        stdout.write("\n");
        resolve(value);
        return;
      }
      if (character === "\u007f" || character === "\b") {
        value = value.slice(0, -1);
      } else {
        value += character;
      }
    }
  };
  stdin.on("data", onData);
});

if (!password) {
  console.error("Password cannot be empty.");
  process.exit(1);
}
const salt = randomBytes(16);
const hash = scryptSync(password, salt, 64);
console.log(`scrypt$${salt.toString("hex")}$${hash.toString("hex")}`);
