#!/usr/bin/env node
import { exitWhenFlushed, installPipeGuard, main } from "./cli/main.js";

installPipeGuard();
await main(process.argv);
await exitWhenFlushed();
