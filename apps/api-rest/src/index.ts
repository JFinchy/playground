import { app } from "./app";

const port = process.env.PORT || 3001;

app.listen(port, (error) => {
  // Express passes a failed bind here; ignored, it reads as a successful start.
  if (error) {
    console.error(error.message);
    process.exit(1);
  }
  console.log(`REST API listening at http://localhost:${port}`);
});
