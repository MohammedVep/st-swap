import { loadBoard } from "@/lib/board";
import { isManager } from "@/lib/session";
import Board from "./Board";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [board, manager] = await Promise.all([loadBoard(), isManager()]);
  return <Board {...board.view()} manager={manager} form={manager ? board.formData() : null} />;
}
