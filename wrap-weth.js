// wrap-weth.ts
const { ethers } = require("ethers");

// === CONFIG ===
const RPC_URL = "https://eth-sepolia.g.alchemy.com/v2/DuCwiVDUaGOhbWN_jOX5d"; // Sepolia RPC
const PRIVATE_KEY =
  "90bf9cdc2c0a308569ae01e4de3f325e4eed960ace712057f8cd370b2083096e"; // <-- CHANGE THIS!
const WETH_ADDRESS = "0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9";
const AMOUNT_ETH = "0.1"; // Wrap 0.1 ETH → 0.1 WETH

// WETH ABI (only deposit)
const WETH_ABI = [
  "function deposit() public payable",
  "function balanceOf(address) view returns (uint256)",
];

async function main() {
  console.log("eee");
  const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);

  console.log("Wallet:", wallet.address);
  const ethBalance = await provider.getBalance(wallet.address);
  console.log("ETH balance:", ethers.utils.formatEther(ethBalance));

  const weth = new ethers.Contract(WETH_ADDRESS, WETH_ABI, wallet);
  const amount = ethers.utils.parseEther(AMOUNT_ETH);

  console.log(`Wrapping ${AMOUNT_ETH} ETH → WETH...`);
  const tx = await weth.deposit({ value: amount, gasLimit: 100_000 });
  console.log("Tx sent:", tx.hash);

  await tx.wait();
  console.log("Wrapped!");

  const wethBalance = await weth.balanceOf(wallet.address);
  console.log("WETH balance:", ethers.utils.formatUnits(wethBalance, 18));
}

main();
