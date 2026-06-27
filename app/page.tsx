import Image from "next/image";
import TableSoccerGame from "@/components/TableSoccerGame";

export default function Home() {
  return (
      <main className="flex h-screen items-center justify-center bg-red-500">
        <TableSoccerGame
          winScore={5}
          ballSpeed={2}
          tableColor="#145C26"
          blueColor="#1E5FCF"
          redColor="#CC2020"
          styles="w-[70%]"
          rodFormation={[
            { team: "blue", count: 1 },
            { team: "blue", count: 2 },
            { team: "red", count: 3 },
            { team: "blue", count: 5 },
            { team: "red", count: 5 },
            { team: "blue", count: 3 },
            { team: "red", count: 2 },
            { team: "red", count: 1 },
          ]}
        />
      </main>
  );
}
