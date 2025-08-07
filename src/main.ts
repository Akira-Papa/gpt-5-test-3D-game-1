import { Game } from './Game'

const app = document.getElementById('app') as HTMLDivElement
const startBtn = document.getElementById('startBtn') as HTMLButtonElement
const lockHint = document.getElementById('lockHint') as HTMLDivElement

let game: Game | null = null

function boot() {
  if (game) return
  game = new Game(app)
}

startBtn.addEventListener('click', () => {
  boot()
  game?.requestPointerLock()
})

window.addEventListener('resize', () => game?.onResize())

