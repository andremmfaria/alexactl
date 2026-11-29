#!/usr/bin/env node
import { exitWhenFlushed, main } from "./cli/main.js";

await main(process.argv);
await exitWhenFlushed();
