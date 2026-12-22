require("./load-env.cjs")();
const mongoose = require("mongoose");
(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: "orders", autoIndex: false, autoCreate: false });
  console.log("Watching orders...");
  const stream = mongoose.connection.db.collection("orders").watch();
  for await (const c of stream) {
    console.log(new Date().toISOString(), c.operationType, String(c.documentKey?._id),
      c.fullDocument?.orderId ?? "", Object.keys(c.updateDescription?.updatedFields ?? {}).join(","));
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
