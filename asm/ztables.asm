; ztables.asm - dispatch tables for zmach.asm (placed at TABLES)
; ---------------------------------------------------------------------
; Dispatch tables: one jump per opcode number
; ---------------------------------------------------------------------
        ORG  TABLES
        TALIGN 15
T2OPA:  JW   ZBADOP         ; 2OP 00
        JW   ZJE
        JW   ZJL
        JW   ZJG
        JW   ZDECCHK
        JW   ZINCCHK
        JW   ZJIN
        JW   ZTEST
        JW   ZOR
        JW   ZAND
        JW   ZTATTR         ; 0A
        JW   ZSATTR
        JW   ZCATTR
        JW   ZSTORE
        JW   XINSERT
        JW   ZLOADW         ; 0F
        TALIGN 8
T2OPB:  JW   ZLOADB         ; 2OP 10
        JW   ZGPROP
        JW   ZGPADDR
        JW   XGNPROP
        JW   ZADD
        JW   ZSUB
        JW   ZMUL
        JW   XDIV
        JW   XMOD           ; 18
        TALIGN 15
T1OP:   JW   ZJZ
        JW   ZGSIB
        JW   ZGCHILD
        JW   ZGPARENT
        JW   ZGPLEN
        JW   ZINC
        JW   ZDEC
        JW   ZPADDR
        JW   ZBADOP
        JW   XREMOVE
        JW   ZPOBJ
        JW   ZRETV
        JW   ZJUMP
        JW   ZPPADDR
        JW   ZLOAD
        JW   ZNOT
        TALIGN 13
T0OP:   JW   ZRTRUE
        JW   ZRFALSE
        JW   ZPRINT
        JW   ZPRRET
        JW   ZNOP
        JW   XSAVE          ; save: magnetic tape, deck 2
        JW   XRESTORE       ; restore: magnetic tape, deck 2
        JW   XRESTART
        JW   ZRETPOP
        JW   ZPOP
        JW   ZQUIT
        JW   ZNEWLN
        JW   ZNOP           ; show_status: no status line
        JW   BRTRUE         ; verify
        TALIGN 11
TVARA:  JW   ZCALL
        JW   ZSTOREW
        JW   ZSTOREB
        JW   XPUTPROP
        JW   XSREAD
        JW   ZPCHAR
        JW   XPNUM
        JW   XRANDOM
        JW   ZPUSH
        JW   ZPULL
        JW   ZNOP           ; split_window
        JW   ZNOP           ; set_window
        TALIGN 5
TVARB:  JW   ZBADOP
        JW   ZBADOP
        JW   ZBADOP
        JW   ZNOP           ; output_stream
        JW   ZNOP           ; input_stream
        JW   ZNOP           ; sound_effect
TABEND:
