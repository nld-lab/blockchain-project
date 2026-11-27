import "dotenv/config";
import { Interface, JsonRpcProvider } from "ethers";
import { votingAbi } from "../src/chain/votingAbi.js";
import validatorNames from "../chain/consensus/validators.json" with { type: "json" };

const rpcUrl = process.env.RPC_URL || "http://127.0.0.1:8545";
const provider = new JsonRpcProvider(rpcUrl);
const contractInterface = new Interface(votingAbi);
const innerWidth = 42;
const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

function paint(text, code) {
  return useColor ? `\x1b[${code}m${text}\x1b[0m` : text;
}

function headingCode(heading) {
  if (heading.includes("Vote")) return "1;32";
  if (heading.includes("Inscription")) return "1;36";
  if (heading.includes("Genesis")) return "1;90";
  if (heading.includes("Publication")) return "1;35";
  if (heading.includes("Clôture")) return "1;31";
  if (heading.includes("Ouverture") || heading.includes("Création")) return "1;33";
  if (heading.includes("Déploiement")) return "1;34";
  if (heading.includes("Vide")) return "2";
  return "1";
} 

const actionLabels = {
  createElection: "Création du scrutin",
  openElection: "Ouverture du scrutin",
  closeElection: "Clôture du scrutin",
  publishResults: "Publication des résultats",
  registerVoter: "Inscription d'un électeur",
  castVote: "Vote",
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readBlock(block) {
  if (block.number === 0) {
    return { heading: "Bloc 0   Genesis", securityHashes: [] };
  }

  const labels = [];
  const securityHashes = [];
  for (const hash of block.transactions) {
    const transaction = await provider.getTransaction(hash);
    if (!transaction) {
      labels.push("Transaction inconnue");
      continue;
    }
    if (!transaction.to) {
      labels.push("Déploiement du contrat");
      continue;
    }
    try {
      const parsed = contractInterface.parseTransaction({ data: transaction.data });
      labels.push(actionLabels[parsed?.name] || parsed?.name || "Transaction");
      if (parsed?.name === "castVote") {
        securityHashes.push(String(parsed.args[0]));
      }
    } catch {
      labels.push("Transaction");
    }
  }

  const heading = labels.length === 0
    ? `Bloc ${block.number}   Vide`
    : `Bloc ${block.number}   ${labels.join(", ")}`;
  return { heading, securityHashes };
}

function signerLabel(address) {
  const name = validatorNames[String(address).toLowerCase()];
  return name ? `${name}  ${address}` : address;
}

function printHashes(block, securityHashes) {
  console.log(`${paint("Previous", "36")}  ${paint(block.parentHash, "2")}`);
  console.log(`${paint("Hash", "32")}      ${block.hash}`);
  for (const securityHash of securityHashes) {
    console.log(`${paint("Security", "33")}  ${securityHash}`);
  }
}

async function printConsensus(blockNumber) {
  const hex = `0x${blockNumber.toString(16)}`;
  try {
    const [proposer, signers] = await Promise.all([
      provider.send("clique_getSigner", [hex]),
      provider.send("clique_getSigners", [hex]),
    ]);
    console.log(`${paint("Proposer", "35")}  ${signerLabel(proposer)}`);
    console.log(`${paint("Signers", "34")}   ${signers.map(signerLabel).join("  |  ")}`);
  } catch {
    // Le nœud Hardhat seul ne fournit pas les validateurs.
  }
}

function printReady(heading) {
  const code = headingCode(heading);
  console.log("");
  console.log(paint(`┌${"─".repeat(innerWidth)}┐`, "36"));
  console.log(`${paint("│ ", "36")}${paint(heading.padEnd(innerWidth - 2), code)}${paint(" │", "36")}`);
  console.log(`${paint("│ ", "36")}${paint("█".repeat(innerWidth - 2), "33")}${paint(" │", "36")}`);
  console.log(paint(`└${"─".repeat(innerWidth)}┘`, "36"));
}

async function showNew(heading) {
  const code = headingCode(heading);
  const visible = heading.slice(0, innerWidth - 2);
  console.log("");
  console.log(paint(`┌${"─".repeat(innerWidth)}┐`, "36"));
  process.stdout.write(paint("│ ", "36"));
  for (const character of visible) {
    process.stdout.write(paint(character, code));
    await sleep(16);
  }
  process.stdout.write(`${" ".repeat(Math.max(0, innerWidth - 2 - visible.length))}${paint(" │", "36")}\n`);
  process.stdout.write(paint("│ ", "36"));
  for (const cell of "█".repeat(innerWidth - 2)) {
    process.stdout.write(paint(cell, "33"));
    await sleep(18);
  }
  process.stdout.write(`${paint(" │", "36")}\n`);
  console.log(paint(`└${"─".repeat(innerWidth)}┘`, "36"));
  await sleep(180);
}

const latest = await provider.getBlockNumber();
for (let number = 0; number <= latest; number += 1) {
  const block = await provider.getBlock(number);
  const { heading, securityHashes } = await readBlock(block);
  printReady(heading);
  printHashes(block, securityHashes);
  await printConsensus(block.number);
}

console.log(paint("\nEn attente des prochains blocs…", "2"));

void provider.on("block", async (number) => {
  try {
    const block = await provider.getBlock(number);
    const { heading, securityHashes } = await readBlock(block);
    await showNew(heading);
    printHashes(block, securityHashes);
    await printConsensus(block.number);
  } catch (error) {
    console.error(paint("Lecture du bloc impossible.", "31"));
    console.error(paint(error.message, "31"));
  }
});
