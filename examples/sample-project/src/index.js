import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FILE = "todos.json";

const load = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : []);
const save = (todos) => writeFileSync(FILE, JSON.stringify(todos, null, 2));

const [command, ...args] = process.argv.slice(2);
const todos = load();

if (command === "add")
{
    todos.push({ text: args.join(" "), done: false });
    save(todos);
}
else if (command === "list")
{
    todos.forEach((todo, index) => console.log(`${index + 1}. [${todo.done ? "x" : " "}] ${todo.text}`));
}
else if (command === "done")
{
    const todo = todos[Number(args[0]) - 1];

    if (todo !== undefined)
    {
        todo.done = true;
        save(todos);
    }
}
else
{
    console.log("사용법: todo add <할 일> | list | done <번호>");
}
