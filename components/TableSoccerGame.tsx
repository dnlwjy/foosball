"use client"

import {
    useEffect,
    useRef,
    useState,
    useCallback,
    useMemo,
    startTransition,
    forwardRef,
    type ComponentType,
    type CSSProperties,
} from "react"
import { useInView } from "framer-motion"

// User request: Completely rewrite TableSoccerGame.tsx with upgraded 840x500 table dimensions, 1-4-2 formation using 3 rods per team, improved kick/collision mechanics, realistic pre-rendered wood/felt visuals, rich player/ball rendering, score text above canvas plus in-canvas pill, focused keyboard handling, requestAnimationFrame loop pause/cleanup, and keep the same Framer property controls and component name/export.

interface MyComponentProps {
    winScore: number
    ballSpeed: number
    tableColor: string
    rodFormation: RodFormationItem[]
    blueColor: string
    redColor: string
    style?: CSSProperties
    styles?: string
}

type Team = "blue" | "red"

type RodFormationItem = {
    team: Team
    count: number
}

type BallState = {
    x: number
    y: number
    vx: number
    vy: number
    r: number
    spin: number
    squashX: number
    squashY: number
    squashVX: number
    squashVY: number
}

type RodState = {
    team: Team
    x: number
    y: number
    offsets: number[]
    minY: number
    maxY: number
}

type ConfettiParticle = {
    x: number
    y: number
    vx: number
    vy: number
    color: string
    w: number
    h: number
    rot: number
    rSpeed: number
    life: number
    maxLife: number
}

const DEFAULT_ROD_FORMATION: RodFormationItem[] = [
    { team: "blue", count: 1 },
    { team: "blue", count: 2 },
    { team: "red", count: 3 },
    { team: "blue", count: 5 },
    { team: "red", count: 5 },
    { team: "blue", count: 3 },
    { team: "red", count: 2 },
    { team: "red", count: 1 },
]

const W = 1000
const H = 600
const BORDER = 32
const FW = W - BORDER * 2
const FH = H - BORDER * 2
const FL = BORDER
const FR = W - BORDER
const FB = H - BORDER
const CX = W / 2
const CY = H / 2
const GOAL_TOP = CY - 76
const GOAL_BOT = CY + 76
const ROD_SPEED = 6
const FRICTION = 0.994
const RESTITUTION = 0.75
const SPIN_FRICTION = 0.982
const MAGNUS_COEFF = 0.011
const QUAD_DRAG = 0.00035
const SQUASH_K = 0.32
const SQUASH_D = 0.52
const TARGET_FPS = 60
const FRAME_TIME = 1000 / TARGET_FPS

function clamp(v: number, min: number, max: number) {
    return Math.max(min, Math.min(max, v))
}

function hexToRgb(hex: string) {
    const clean = hex.replace("#", "")
    const full =
        clean.length === 3
            ? clean
                  .split("")
                  .map((c) => c + c)
                  .join("")
            : clean
    const parsed = Number.parseInt(full, 16)
    return {
        r: (parsed >> 16) & 255,
        g: (parsed >> 8) & 255,
        b: parsed & 255,
    }
}

function rgbToHex(r: number, g: number, b: number) {
    return `#${[r, g, b]
        .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0"))
        .join("")}`
}

function lightenHex(hex: string, amount: number) {
    const { r, g, b } = hexToRgb(hex)
    return rgbToHex(
        r + (255 - r) * amount,
        g + (255 - g) * amount,
        b + (255 - b) * amount
    )
}

function darkenHex(hex: string, amount: number) {
    const { r, g, b } = hexToRgb(hex)
    return rgbToHex(r * (1 - amount), g * (1 - amount), b * (1 - amount))
}

function circleRectIntersects(
    cx: number,
    cy: number,
    cr: number,
    rx: number,
    ry: number,
    rw: number,
    rh: number
) {
    const nearestX = Math.max(rx, Math.min(cx, rx + rw))
    const nearestY = Math.max(ry, Math.min(cy, ry + rh))
    const dx = cx - nearestX
    const dy = cy - nearestY
    return dx * dx + dy * dy <= cr * cr
}

function drawPentagon(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    rotation = -Math.PI / 2
) {
    ctx.beginPath()
    for (let i = 0; i < 5; i++) {
        const a = rotation + (Math.PI * 2 * i) / 5
        const px = x + Math.cos(a) * radius
        const py = y + Math.sin(a) * radius
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
    }
    ctx.closePath()
}

function drawBall(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    squashX = 1,
    squashY = 1
) {
    const ballScale = r / 9
    ctx.save()
    ctx.fillStyle = "rgba(0,0,0,0.3)"
    ctx.beginPath()
    ctx.ellipse(
        x + 4 * ballScale * squashX,
        y + 5 * ballScale * squashY,
        r * 1.1 * squashX,
        r * 0.7 * squashY,
        0,
        0,
        Math.PI * 2
    )
    ctx.fill()

    const g = ctx.createRadialGradient(
        x - r * 0.3,
        y - r * 0.35,
        r * 0.2,
        x,
        y,
        r
    )
    g.addColorStop(0, "#ffffff")
    g.addColorStop(0.6, "#d8d8d8")
    g.addColorStop(1, "#909090")
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(x, y, r * squashX, r * squashY, 0, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = "#1b1b1b"
    drawPentagon(ctx, x, y, r * 0.3)
    ctx.fill()
    for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (Math.PI * 2 * i) / 5
        drawPentagon(
            ctx,
            x + Math.cos(a) * r * 0.7,
            y + Math.sin(a) * r * 0.7,
            r * 0.22,
            a
        )
        ctx.fill()
    }

    const h = ctx.createRadialGradient(
        x - r * 0.38,
        y - r * 0.4,
        r * 0.05,
        x - r * 0.38,
        y - r * 0.4,
        r * 0.42
    )
    h.addColorStop(0, "rgba(255,255,255,0.9)")
    h.addColorStop(1, "rgba(255,255,255,0)")
    ctx.fillStyle = h
    ctx.beginPath()
    ctx.ellipse(x, y, r * squashX, r * squashY, 0, 0, Math.PI * 2)
    ctx.fill()

    ctx.strokeStyle = "rgba(255,255,255,0.2)"
    ctx.lineWidth = 1.2 * ballScale
    ctx.beginPath()
    ctx.ellipse(
        x,
        y,
        (r - 1.2) * squashX,
        (r - 1.2) * squashY,
        0,
        Math.PI * 0.15,
        Math.PI * 0.5
    )
    ctx.stroke()
    ctx.restore()
}

function drawPlayer(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    kick: number,
    primaryColor: string,
    lightColor: string,
    darkColor: string
) {
    // Top-down rendering
    const scale = 2 + kick * 0
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = "rgba(0,0,0,0.35)"
    ctx.beginPath()
    ctx.ellipse(2.5, 3, 7.5 * scale, 7.5 * scale, 0, 0, Math.PI * 2)
    ctx.fill()
    const bg = ctx.createRadialGradient(
        -2.5 * scale,
        -2.5 * scale,
        0.5,
        0,
        0,
        9 * scale
    )
    bg.addColorStop(0, lightColor)
    bg.addColorStop(0.5, primaryColor)
    bg.addColorStop(1, darkColor)
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.arc(0, 0, 8 * scale, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "rgba(255,255,255,0.25)"
    ctx.fillRect(-3.5 * scale, -1.5 * scale, 7 * scale, 3 * scale)
    ctx.fillStyle = "rgba(255,255,255,0.55)"
    ctx.beginPath()
    ctx.ellipse(
        -2.8 * scale,
        -2.8 * scale,
        2.6 * scale,
        1.6 * scale,
        -0.8,
        0,
        Math.PI * 2
    )
    ctx.fill()
    ctx.strokeStyle = "rgba(0,0,0,0.28)"
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.arc(0, 0, 8 * scale, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
}

function getCanvasPoint(
    e: MouseEvent | PointerEvent,
    canvas: HTMLCanvasElement
) {
    const rect = canvas.getBoundingClientRect()

    return {
        x: ((e.clientX - rect.left) / rect.width) * W,
        y: ((e.clientY - rect.top) / rect.height) * H,
    }
}

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any-prefer-fixed
 */
export default function TableSoccerGame(props: MyComponentProps) {
    const {
        winScore = 5,
        ballSpeed = 5,
        tableColor = "#2a7040",
        rodFormation = DEFAULT_ROD_FORMATION,
        blueColor = "#1e5fcf",
        redColor = "#cc2020",
        style,
        styles,
    } = props

    const bluePalette = useMemo(
        () => ({
            light: lightenHex(blueColor, 0.55),
            dark: darkenHex(blueColor, 0.38),
        }),
        [blueColor]
    )

    const redPalette = useMemo(
        () => ({
            light: lightenHex(redColor, 0.55),
            dark: darkenHex(redColor, 0.38),
        }),
        [redColor]
    )

    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
    const wrapperRef = useRef<HTMLDivElement | null>(null)
    const offscreenRef = useRef<{
        wood: HTMLCanvasElement | null
        felt: HTMLCanvasElement | null
        overlay: HTMLCanvasElement | null
    }>({ wood: null, felt: null, overlay: null })
    const rodGradientRef = useRef<Map<number, CanvasGradient>>(new Map())
    const rafRef = useRef<number>(0)
    const lastFrameTimeRef = useRef<number>(0)
    const keysRef = useRef<Record<string, boolean>>({})
    const scoreRef = useRef({ p1: 0, p2: 0 })
    const winnerRef = useRef<number | null>(null)
    const kickPhase1Ref = useRef(0)
    const kickPhase2Ref = useRef(0)
    const kickDir1Ref = useRef<1 | -1>(1)
    const kickDir2Ref = useRef<1 | -1>(-1)
    const p1RodsRef = useRef<RodState[]>([])
    const p2RodsRef = useRef<RodState[]>([])
    const draggingBallRef = useRef(false)

    const generatedRods = useMemo<{ blue: RodState[]; red: RodState[] }>(() => {
        const normalized: RodFormationItem[] = (
            Array.isArray(rodFormation) && rodFormation.length > 0
                ? rodFormation
                : DEFAULT_ROD_FORMATION
        ).map((item) => ({
            team: item?.team === "red" ? "red" : "blue",
            count: clamp(Math.round(item?.count ?? 1), 1, 6),
        }))
        const count = normalized.length
        const xStart = FL + 86
        const xEnd = FR - 86
        const playerHalf = 16
        const spacing = 68

        const allRods = normalized.map((item, index) => {
            const x =
                count <= 1
                    ? CX
                    : xStart + ((xEnd - xStart) * index) / (count - 1)
            const offsets =
                item.count <= 1
                    ? [0]
                    : Array.from(
                          { length: item.count },
                          (_, i) => (i - (item.count - 1) / 2) * spacing
                      )
            const minOffset = offsets[0]
            const maxOffset = offsets[offsets.length - 1]
            const minY = BORDER + playerHalf - minOffset
            const maxY = H - BORDER - playerHalf - maxOffset

            return {
                team: item.team,
                x,
                y: CY,
                offsets,
                minY,
                maxY,
            } satisfies RodState
        })

        return {
            blue: allRods.filter((rod) => rod.team === "blue"),
            red: allRods.filter((rod) => rod.team === "red"),
        }
    }, [rodFormation])

    const [, setScores] = useState({ p1: 0, p2: 0 })
    const [winner, setWinner] = useState<number | null>(null)

    const isInView = useInView(wrapperRef, { amount: 0.2 })

    useEffect(() => {
        p1RodsRef.current = generatedRods.blue.map((rod) => ({ ...rod, y: CY }))
        p2RodsRef.current = generatedRods.red.map((rod) => ({ ...rod, y: CY }))
    }, [generatedRods])

    const ballRef = useRef<BallState>({
        x: CX,
        y: CY,
        vx: 0,
        vy: 0,
        r: 14,
        spin: 0,
        squashX: 1,
        squashY: 1,
        squashVX: 0,
        squashVY: 0,
    })
    const frameCounterRef = useRef(0)
    const confettiRef = useRef<ConfettiParticle[]>([])

    const resetBall = useCallback(
        (direction: number) => {
            const ball = ballRef.current
            const angle = (Math.random() * Math.PI) / 2 - Math.PI / 4
            ball.x = CX
            ball.y = CY
            ball.vx = Math.cos(angle) * ballSpeed * direction
            ball.vy = Math.sin(angle) * ballSpeed
        },
        [ballSpeed]
    )

    const spawnConfetti = useCallback((scorer: 1 | 2) => {
        const pal =
            scorer === 1
                ? ["#1e5fcf", "#4a86ff", "#fff", "#ffd700", "#00e5ff"]
                : ["#cc2020", "#ff5555", "#fff", "#ffd700", "#ff8c00"]
        const ox = scorer === 1 ? BORDER + 50 : W - BORDER - 50
        confettiRef.current.push(
            ...Array.from({ length: 85 }, () => {
                const a = Math.random() * Math.PI * 2
                const s = 3 + Math.random() * 7
                return {
                    x: ox + (Math.random() - 0.5) * 80,
                    y: CY + (Math.random() - 0.5) * 120,
                    vx: Math.cos(a) * s,
                    vy: Math.sin(a) * s - 2.5,
                    color: pal[Math.floor(Math.random() * pal.length)],
                    w: 5 + Math.random() * 6,
                    h: 3 + Math.random() * 4,
                    rot: Math.random() * 6.28,
                    rSpeed: (Math.random() - 0.5) * 0.28,
                    life: 0,
                    maxLife: 100 + Math.random() * 60,
                }
            })
        )
    }, [])

    const restartGame = useCallback(() => {
        scoreRef.current = { p1: 0, p2: 0 }
        winnerRef.current = null
        kickPhase1Ref.current = 0
        kickPhase2Ref.current = 0
        p1RodsRef.current.forEach((rod) => {
            rod.y = CY
        })
        p2RodsRef.current.forEach((rod) => {
            rod.y = CY
        })
        startTransition(() => {
            setScores({ p1: 0, p2: 0 })
            setWinner(null)
        })
        resetBall(Math.random() > 0.5 ? 1 : -1)
    }, [resetBall])

    const registerGoal = useCallback(
        (player: 1 | 2) => {
            const next = { ...scoreRef.current }
            if (player === 1) next.p1 += 1
            if (player === 2) next.p2 += 1
            scoreRef.current = next
            if (typeof window !== "undefined") {
                window.dispatchEvent(
                    new CustomEvent("foosball:goal", {
                        detail: { scorer: player, p1: next.p1, p2: next.p2 },
                    })
                )
            }

            spawnConfetti(player)
            const nextWinner =
                next.p1 >= winScore ? 1 : next.p2 >= winScore ? 2 : null
            winnerRef.current = nextWinner
            startTransition(() => {
                setScores(next)
                setWinner(nextWinner)
            })

            if (nextWinner === null) {
                resetBall(player === 1 ? -1 : 1)
            } else {
                const ball = ballRef.current
                ball.vx = 0
                ball.vy = 0
            }
        },
        [resetBall, winScore]
    )

    const buildWoodTexture = useCallback(() => {
        if (typeof document === "undefined") return
        const wood = document.createElement("canvas")
        wood.width = W
        wood.height = H
        const ctx = wood.getContext("2d")
        if (!ctx) return

        ctx.fillStyle = "#101410"
        ctx.fillRect(0, 0, W, H)

        const shadowLeft = ctx.createLinearGradient(BORDER, 0, BORDER + 26, 0)
        shadowLeft.addColorStop(0, "rgba(0,0,0,0.35)")
        shadowLeft.addColorStop(1, "rgba(0,0,0,0)")
        ctx.fillStyle = shadowLeft
        ctx.fillRect(BORDER, BORDER, 26, FH)

        const shadowRight = ctx.createLinearGradient(FR - 26, 0, FR, 0)
        shadowRight.addColorStop(0, "rgba(0,0,0,0)")
        shadowRight.addColorStop(1, "rgba(0,0,0,0.35)")
        ctx.fillStyle = shadowRight
        ctx.fillRect(FR - 26, BORDER, 26, FH)

        const shadowTop = ctx.createLinearGradient(0, BORDER, 0, BORDER + 26)
        shadowTop.addColorStop(0, "rgba(0,0,0,0.35)")
        shadowTop.addColorStop(1, "rgba(0,0,0,0)")
        ctx.fillStyle = shadowTop
        ctx.fillRect(BORDER, BORDER, FW, 26)

        const shadowBottom = ctx.createLinearGradient(0, FB - 26, 0, FB)
        shadowBottom.addColorStop(0, "rgba(0,0,0,0)")
        shadowBottom.addColorStop(1, "rgba(0,0,0,0.35)")
        ctx.fillStyle = shadowBottom
        ctx.fillRect(BORDER, FB - 26, FW, 26)

        offscreenRef.current.wood = wood
    }, [])

    const buildFeltTexture = useCallback(() => {
        if (typeof document === "undefined") return
        const felt = document.createElement("canvas")
        felt.width = FW
        felt.height = FH
        const ctx = felt.getContext("2d")
        if (!ctx) return

        ctx.fillStyle = tableColor
        ctx.fillRect(0, 0, FW, FH)

        for (let i = 0; i < 8; i++) {
            ctx.fillStyle =
                i % 2 === 0 ? "rgba(255,255,255,0.022)" : "rgba(0,0,0,0.03)"
            ctx.fillRect((i * FW) / 8, 0, FW / 8, FH)
        }

        ctx.strokeStyle = "rgba(0,0,0,0.055)"
        ctx.lineWidth = 1
        for (let d = -FH; d < FW + FH; d += 5) {
            ctx.beginPath()
            ctx.moveTo(d, 0)
            ctx.lineTo(d - FH, FH)
            ctx.stroke()
        }
        ctx.strokeStyle = "rgba(255,255,255,0.018)"
        for (let d = -FH + 2; d < FW + FH; d += 10) {
            ctx.beginPath()
            ctx.moveTo(d, 0)
            ctx.lineTo(d - FH, FH)
            ctx.stroke()
        }

        const v = ctx.createRadialGradient(
            FW / 2,
            FH / 2,
            FW * 0.14,
            FW / 2,
            FH / 2,
            FW * 0.66
        )
        v.addColorStop(0, "rgba(0,0,20,0)")
        v.addColorStop(1, "rgba(0,0,20,0.38)")
        ctx.fillStyle = v
        ctx.fillRect(0, 0, FW, FH)

        ctx.strokeStyle = "rgba(255,255,255,0.75)"
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.moveTo(FW / 2, 0)
        ctx.lineTo(FW / 2, FH)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(FW / 2, FH / 2, 52, 0, Math.PI * 2)
        ctx.stroke()

        ctx.fillStyle = "rgba(255,255,255,0.75)"
        ctx.beginPath()
        ctx.arc(FW / 2, FH / 2, 3, 0, Math.PI * 2)
        ctx.fill()

        ctx.strokeStyle = "rgba(255,255,255,0.55)"
        ctx.lineWidth = 1.8
        ctx.strokeRect(10, FH / 2 - 90, 85, 180)
        ctx.strokeRect(FW - 95, FH / 2 - 90, 85, 180)

        const goalGrad = ctx.createLinearGradient(0, 0, BORDER, 0)
        goalGrad.addColorStop(0, "rgba(145,145,130,0.45)")
        goalGrad.addColorStop(1, "rgba(0,0,0,0)")
        ctx.fillStyle = "#c8ccc0"
        ctx.fillRect(0, GOAL_TOP - BORDER, BORDER, GOAL_BOT - GOAL_TOP)
        ctx.fillRect(
            FW - BORDER,
            GOAL_TOP - BORDER,
            BORDER,
            GOAL_BOT - GOAL_TOP
        )
        ctx.fillStyle = goalGrad
        ctx.fillRect(0, GOAL_TOP - BORDER, BORDER, GOAL_BOT - GOAL_TOP)
        ctx.save()
        ctx.translate(FW, 0)
        ctx.scale(-1, 1)
        ctx.fillRect(0, GOAL_TOP - BORDER, BORDER, GOAL_BOT - GOAL_TOP)
        ctx.restore()

        ctx.strokeStyle = "rgba(255,255,255,0.85)"
        ctx.lineWidth = 1.4
        for (let y = GOAL_TOP - BORDER; y <= GOAL_BOT - BORDER; y += 8) {
            ctx.beginPath()
            ctx.moveTo(2, y)
            ctx.lineTo(BORDER - 2, y)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(FW - BORDER + 2, y)
            ctx.lineTo(FW - 2, y)
            ctx.stroke()
        }
        for (let x = 2; x <= BORDER - 2; x += 8) {
            ctx.beginPath()
            ctx.moveTo(x, GOAL_TOP - BORDER)
            ctx.lineTo(x, GOAL_BOT - BORDER)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(FW - BORDER + x, GOAL_TOP - BORDER)
            ctx.lineTo(FW - BORDER + x, GOAL_BOT - BORDER)
            ctx.stroke()
        }

        offscreenRef.current.felt = felt
    }, [tableColor])

    const buildOverlayTexture = useCallback(() => {
        if (typeof document === "undefined") return
        const overlay = document.createElement("canvas")
        overlay.width = W
        overlay.height = H
        const ctx = overlay.getContext("2d")
        if (!ctx) return

        const depth = ctx.createRadialGradient(
            CX,
            CY,
            FW * 0.3,
            CX,
            CY,
            FW * 0.75
        )
        depth.addColorStop(0, "rgba(0,0,15,0)")
        depth.addColorStop(1, "rgba(0,0,15,0.35)")
        ctx.fillStyle = depth
        ctx.fillRect(BORDER, BORDER, FW, FH)

        const inner = 28
        const leftShadow = ctx.createLinearGradient(
            BORDER,
            0,
            BORDER + inner,
            0
        )
        leftShadow.addColorStop(0, "rgba(0,0,0,0.3)")
        leftShadow.addColorStop(1, "rgba(0,0,0,0)")
        ctx.fillStyle = leftShadow
        ctx.fillRect(BORDER, BORDER, inner, FH)

        const rightShadow = ctx.createLinearGradient(FR - inner, 0, FR, 0)
        rightShadow.addColorStop(0, "rgba(0,0,0,0)")
        rightShadow.addColorStop(1, "rgba(0,0,0,0.3)")
        ctx.fillStyle = rightShadow
        ctx.fillRect(FR - inner, BORDER, inner, FH)

        const topShadow = ctx.createLinearGradient(0, BORDER, 0, BORDER + inner)
        topShadow.addColorStop(0, "rgba(0,0,0,0.3)")
        topShadow.addColorStop(1, "rgba(0,0,0,0)")
        ctx.fillStyle = topShadow
        ctx.fillRect(BORDER, BORDER, FW, inner)

        const bottomShadow = ctx.createLinearGradient(0, FB - inner, 0, FB)
        bottomShadow.addColorStop(0, "rgba(0,0,0,0)")
        bottomShadow.addColorStop(1, "rgba(0,0,0,0.3)")
        ctx.fillStyle = bottomShadow
        ctx.fillRect(BORDER, FB - inner, FW, inner)

        offscreenRef.current.overlay = overlay
    }, [])

    const draw = useCallback(() => {
        const ctx = ctxRef.current
        if (!ctx) return

        frameCounterRef.current += 1
        if (
            frameCounterRef.current % 3 === 0 &&
            typeof window !== "undefined"
        ) {
            const b = ballRef.current
            window.dispatchEvent(
                new CustomEvent("foosball:ball", {
                    detail: { x: b.x, y: b.y, vx: b.vx, vy: b.vy },
                })
            )
        }
        ctx.clearRect(0, 0, W, H)
        const wood = offscreenRef.current.wood
        const felt = offscreenRef.current.felt
        const overlay = offscreenRef.current.overlay
        if (wood) ctx.drawImage(wood, 0, 0)
        else {
            ctx.fillStyle = "#3d1f00"
            ctx.fillRect(0, 0, W, H)
        }
        if (felt) ctx.drawImage(felt, BORDER, BORDER)
        else {
            ctx.fillStyle = tableColor
            ctx.fillRect(BORDER, BORDER, FW, FH)
        }

        const drawRod = (x: number) => {
            let rodGrad = rodGradientRef.current.get(x)
            if (!rodGrad) {
                rodGrad = ctx.createLinearGradient(x - 4, 0, x + 4, 0)
                rodGrad.addColorStop(0, "#444")
                rodGrad.addColorStop(0.25, "#bbb")
                rodGrad.addColorStop(0.5, "#eee")
                rodGrad.addColorStop(0.75, "#aaa")
                rodGrad.addColorStop(1, "#333")
                rodGradientRef.current.set(x, rodGrad)
            }
            ctx.fillStyle = rodGrad
            ctx.fillRect(x - 3, BORDER, 6, H - BORDER * 2)
        }

        const k1 = kickPhase1Ref.current
        const k2 = kickPhase2Ref.current
        p1RodsRef.current.forEach((rod) => drawRod(rod.x))
        p2RodsRef.current.forEach((rod) => drawRod(rod.x))

        const kd1 = kickDir1Ref.current
        p1RodsRef.current.forEach((rod) => {
            rod.offsets.forEach((offset) => {
                drawPlayer(
                    ctx,
                    rod.x + k1 * 14 * kd1,
                    rod.y + offset,
                    k1,
                    blueColor,
                    bluePalette.light,
                    bluePalette.dark
                )
            })
        })
        const kd2 = kickDir2Ref.current
        p2RodsRef.current.forEach((rod) => {
            rod.offsets.forEach((offset) => {
                drawPlayer(
                    ctx,
                    rod.x + k2 * 14 * kd2,
                    rod.y + offset,
                    k2,
                    redColor,
                    redPalette.light,
                    redPalette.dark
                )
            })
        })

        const ball = ballRef.current
        drawBall(
            ctx,
            ball.x,
            ball.y,
            ball.r,
            ball.squashX ?? 1,
            ball.squashY ?? 1
        )

        confettiRef.current.forEach((p) => {
            const a = 1 - p.life / p.maxLife
            ctx.save()
            ctx.globalAlpha = a
            ctx.translate(p.x, p.y)
            ctx.rotate(p.rot)
            ctx.fillStyle = p.color
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
            ctx.restore()
        })
        if (overlay) ctx.drawImage(overlay, 0, 0)
    }, [blueColor, redColor, tableColor, bluePalette, redPalette])

    const update = useCallback(() => {
        if (winnerRef.current !== null) return

        const ball = ballRef.current
        if (draggingBallRef.current) {
            return
        }
        const keys = keysRef.current

        const p1Delta =
            (keys["s"] ? ROD_SPEED : 0) - (keys["w"] ? ROD_SPEED : 0)
        const p2Delta =
            (keys["arrowdown"] ? ROD_SPEED : 0) -
            (keys["arrowup"] ? ROD_SPEED : 0)
        p1RodsRef.current.forEach((rod) => {
            rod.y = clamp(rod.y + p1Delta, rod.minY, rod.maxY)
        })
        p2RodsRef.current.forEach((rod) => {
            rod.y = clamp(rod.y + p2Delta, rod.minY, rod.maxY)
        })

        kickPhase1Ref.current = Math.max(0, kickPhase1Ref.current - 0.06)
        kickPhase2Ref.current = Math.max(0, kickPhase2Ref.current - 0.06)

        ball.vx += ball.spin * MAGNUS_COEFF * ball.vy
        ball.vy -= ball.spin * MAGNUS_COEFF * ball.vx
        ball.spin *= SPIN_FRICTION
        ball.squashVX += (1 - ball.squashX) * SQUASH_K
        ball.squashVX *= SQUASH_D
        ball.squashX += ball.squashVX
        ball.squashVY += (1 - ball.squashY) * SQUASH_K
        ball.squashVY *= SQUASH_D
        ball.squashY += ball.squashVY
        ball.x += ball.vx
        ball.y += ball.vy
        const _spd = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy)
        ball.vx *= FRICTION * Math.max(0, 1 - QUAD_DRAG * _spd)
        ball.vy *= FRICTION * Math.max(0, 1 - QUAD_DRAG * _spd)

        if (ball.y - ball.r <= BORDER) {
            ball.y = BORDER + ball.r
            ball.vy *= -RESTITUTION
        } else if (ball.y + ball.r >= H - BORDER) {
            ball.y = H - BORDER - ball.r
            ball.vy *= -RESTITUTION
        }

        const inGoalOpening = ball.y > GOAL_TOP && ball.y < GOAL_BOT
        if (ball.x - ball.r <= BORDER) {
            if (inGoalOpening) {
                registerGoal(2)
                return
            }
            ball.x = BORDER + ball.r
            ball.vx *= -RESTITUTION
        } else if (ball.x + ball.r >= W - BORDER) {
            if (inGoalOpening) {
                registerGoal(1)
                return
            }
            ball.x = W - BORDER - ball.r
            ball.vx *= -RESTITUTION
        }

        const resolveTeam = (isLeft: boolean) => {
            const rods = isLeft ? p1RodsRef.current : p2RodsRef.current
            const kick = isLeft ? kickPhase1Ref.current : kickPhase2Ref.current
            const pushDir = isLeft ? 1 : -1
            let closestIndex = 0
            let closestDist = Infinity
            rods.forEach((rod, idx) => {
                const d = Math.abs(ball.x - rod.x)
                if (d < closestDist) {
                    closestDist = d
                    closestIndex = idx
                }
            })

            for (let i = 0; i < rods.length; i++) {
                const rod = rods[i]

                if (Math.abs(ball.x - rod.x) > 55) {
                    continue
                }
                for (const offset of rod.offsets) {
                    const py = rod.y + offset
                    const pieceW = 28 + kick * 40
                    const pieceH = 56
                    const shift = kick * 14 * (isLeft ? 1 : -1)
                    const rx = rod.x + shift - pieceW / 2
                    const ry = py - pieceH / 2
                    if (
                        !circleRectIntersects(
                            ball.x,
                            ball.y,
                            ball.r + 2,
                            rx,
                            ry,
                            pieceW,
                            pieceH
                        )
                    ) {
                        continue
                    }

                    const fromCenter = (ball.y - py) * 0.08

                    if (i === closestIndex && kick > 0.02) {
                        const speed =
                            Math.max(5.5, Math.abs(ball.vx)) * (1 + kick * 0.6)

                        ball.vx =
                            (isLeft
                                ? kickDir1Ref.current
                                : kickDir2Ref.current) * speed

                        ball.vy += fromCenter
                    } else {
                        // passive collision
                        ball.vx = -ball.vx * RESTITUTION
                        ball.vy += fromCenter * 0.2
                    }

                    // posisi pemain
                    const playerCenterX = rod.x + shift

                    // keluarkan bola dari sisi tabrakan
                    if (ball.x < playerCenterX) {
                        ball.x = rx - ball.r - 1
                    } else {
                        ball.x = rx + pieceW + ball.r + 1
                    }

                    return
                }
            }
        }

        let write = 0
        for (let i = 0; i < confettiRef.current.length; i++) {
            const p = confettiRef.current[i]
            p.x += p.vx
            p.y += p.vy
            p.vy += 0.18
            p.vx *= 0.984
            p.rot += p.rSpeed
            p.life++
            if (p.life < p.maxLife) {
                confettiRef.current[write] = p
                write++
            }
        }
        confettiRef.current.length = write
        resolveTeam(true)
        resolveTeam(false)
    }, [registerGoal])

    const pressKick = useCallback((side: "left" | "right", dir: 1 | -1) => {
        if (side === "left") {
            kickPhase1Ref.current = 1
            kickDir1Ref.current = dir
        } else {
            kickPhase2Ref.current = 1
            kickDir2Ref.current = dir
        }
    }, [])

    useEffect(() => {
        if (typeof window === "undefined") return
        resetBall(Math.random() > 0.5 ? 1 : -1)
    }, [resetBall])

    useEffect(() => {
        if (typeof window === "undefined") return
        const onReset = () => {
            resetBall(Math.random() > 0.5 ? 1 : -1)
        }
        window.addEventListener("foosball:reset", onReset)
        return () => {
            window.removeEventListener("foosball:reset", onReset)
        }
    }, [resetBall])

    useEffect(() => {
        if (typeof window === "undefined") return
        buildWoodTexture()
    }, [buildWoodTexture])

    useEffect(() => {
        if (typeof window === "undefined") return
        buildFeltTexture()
    }, [buildFeltTexture])

    useEffect(() => {
        if (typeof window === "undefined") return
        buildOverlayTexture()
    }, [buildOverlayTexture])

    useEffect(() => {
        if (typeof window === "undefined") return

        const onKeyDown = (event: KeyboardEvent) => {
            const key = event.key.toLowerCase()
            if (
                ["w", "s", "arrowup", "arrowdown", " ", "enter"].includes(key)
            ) {
                event.preventDefault()
            }
            keysRef.current[key] = true
            if (key === "a") pressKick("left", -1)
            if (key === "d") pressKick("left", 1)
            if (key === "arrowleft") pressKick("right", -1)
            if (key === "arrowright") pressKick("right", 1)
        }

        const onKeyUp = (event: KeyboardEvent) => {
            keysRef.current[event.key.toLowerCase()] = false
        }

        window.addEventListener("keydown", onKeyDown)
        window.addEventListener("keyup", onKeyUp)

        return () => {
            window.removeEventListener("keydown", onKeyDown)
            window.removeEventListener("keyup", onKeyUp)
        }
    }, [pressKick])

    useEffect(() => {
        if (typeof window === "undefined") return

        const canvas = canvasRef.current
        if (!canvas) return
        ctxRef.current = canvas.getContext("2d")
        const onPointerDown = (e: PointerEvent) => {
            const ball = ballRef.current
            const pos = getCanvasPoint(e, canvas)

            const dx = pos.x - ball.x
            const dy = pos.y - ball.y

            if (dx * dx + dy * dy <= ball.r * ball.r * 4) {
                draggingBallRef.current = true

                ball.vx = 0
                ball.vy = 0
                ball.spin = 0
            }
        }

        const onPointerMove = (e: PointerEvent) => {
            if (!draggingBallRef.current) return

            const ball = ballRef.current
            const pos = getCanvasPoint(e, canvas)

            ball.x = clamp(pos.x, BORDER + ball.r, W - BORDER - ball.r)
            ball.y = clamp(pos.y, BORDER + ball.r, H - BORDER - ball.r)

            ball.vx = 0
            ball.vy = 0
        }

        const onPointerUp = () => {
            draggingBallRef.current = false
        }

        canvas.addEventListener("pointerdown", onPointerDown)
        window.addEventListener("pointermove", onPointerMove)
        window.addEventListener("pointerup", onPointerUp)
        rodGradientRef.current.clear()
        lastFrameTimeRef.current = 0

        const run = (time: number) => {
            if (lastFrameTimeRef.current === 0) {
                lastFrameTimeRef.current = time
            }
            const delta = time - lastFrameTimeRef.current
            if (delta < FRAME_TIME) {
                rafRef.current = window.requestAnimationFrame(run)
                return
            }
            lastFrameTimeRef.current = time
            update()
            draw()
            rafRef.current = window.requestAnimationFrame(run)
        }

        draw()
        if (isInView) {
            rafRef.current = window.requestAnimationFrame(run)
        }

        return () => {
            canvas.removeEventListener("pointerdown", onPointerDown)
            window.removeEventListener("pointermove", onPointerMove)
            window.removeEventListener("pointerup", onPointerUp)

            if (rafRef.current) {
                window.cancelAnimationFrame(rafRef.current)
            }

            ctxRef.current = null
        }
    }, [draw, isInView, update])

    return (
        <div
            ref={wrapperRef}
            className={styles}
            style={{
                ...style,
                position: "relative",
                width: "100%",
                aspectRatio: "1000 / 600",
                background: "#0a0a0a",
                fontFamily:
                    "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
                color: "#FFFFFF",
                userSelect: "none",
            }}
        >
            <canvas
                ref={canvasRef}
                width={W}
                height={H}
                style={{
                    width: "100%",
                    height: "100%",
                    display: "block",
                    borderRadius: 8,
                    outline: "none",
                }}
                aria-label="Table soccer game canvas"
                role="application"
            />

            {winner !== null && (
                <div
                    style={{
                        position: "absolute",
                        inset: 0,
                        background: "rgba(0, 0, 0, 0.6)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 16,
                    }}
                >
                    <div
                        style={{
                            fontSize: 36,
                            fontWeight: 800,
                            textAlign: "center",
                        }}
                    >
                        {winner === 1
                            ? "🏆 Blue Team Wins!"
                            : "🏆 Red Team Wins!"}
                    </div>
                    <button
                        type="button"
                        onClick={restartGame}
                        style={{
                            border: "none",
                            borderRadius: 10,
                            padding: "10px 18px",
                            fontSize: 16,
                            fontWeight: 700,
                            background: winner === 1 ? "#1e5fcf" : "#cc2020",
                            color: "#FFFFFF",
                            cursor: "pointer",
                        }}
                        aria-label="Play table soccer game again"
                    >
                        Play Again
                    </button>
                </div>
            )}
        </div>
    )
}



export function ScoreDisplay({ team = "blue" }: { team: "blue" | "red" }) {
    const [score, setScore] = useState(0)
    const [bump, setBump] = useState(false)
    useEffect(() => {
        if (typeof window === "undefined") return
        const onGoal = (e: Event) => {
            const d = (e as CustomEvent<{ p1: number; p2: number }>).detail
            setScore(team === "blue" ? d.p1 : d.p2)
            setBump(true)
            setTimeout(() => setBump(false), 380)
        }
        window.addEventListener("foosball:goal", onGoal)
        return () => window.removeEventListener("foosball:goal", onGoal)
    }, [team])
    const color = team === "blue" ? "#1e5fcf" : "#cc2020"
    return (
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
            }}
        >
            <span
                style={{
                    fontSize: 56,
                    fontWeight: 900,
                    fontFamily: "'Proxima Nova Condensed', Inter, sans-serif",
                    color,
                    lineHeight: 1,
                    display: "block",
                    transform: bump ? "scale(1.4)" : "scale(1)",
                    transition:
                        "transform 0.35s cubic-bezier(0.34,1.56,0.64,1)",
                }}
            >
                {score}
            </span>
        </div>
    )
}


export function withResetBall(Component: ComponentType<any>): ComponentType {
    return forwardRef((props: any, ref) => {
        const { onClick, ...rest } = props
        return (
            <Component
                ref={ref}
                {...rest}
                onClick={(event: any) => {
                    if (typeof onClick === "function") onClick(event)
                    if (typeof window !== "undefined") {
                        window.dispatchEvent(new CustomEvent("foosball:reset"))
                    }
                }}
            />
        )
    })
}
