import { app } from "./app";

const port = process.env.PORT || 3001;

app.listen(port, () => {
  console.log(`REST API listening at http://localhost:${port}`);
});
