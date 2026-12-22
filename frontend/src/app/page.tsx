import { redirect } from "next/navigation";
import { readIdentity } from "../features/identity/session";

export default async function Home() {
  redirect((await readIdentity()) ? "/workspace" : "/sign-in");
}
