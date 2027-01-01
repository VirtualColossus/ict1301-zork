; =====================================================================
; print.asm - Zork on Flossie, stage 1: printing on the Flexowriter
;
; PRINTS   print the string whose text pointer is in TPTR
; FLUSHW   type out the word waiting in the word-wrap buffer
; NEWLINE  end the current line
;
; Text pointer (layout 'textPointer'): digit 7 = code position in the
; word (0-5), digits 8-12 = drum word address (decimal).
; Codes are read from the drum a decade at a time into BUF. Abbreviations
; are one word each and must already be in the IAS at ABBASE.
; Output is word-wrapped at WIDTH columns. Shift codes are skipped when
; indicator 69 shows the Flexowriter is already in that case.
;
; Needs the Mill Switch set to Hex (functions 70-78 work on the codes).
; Symbols the including program must define:
;   ABBASE  IAS address of abbreviation 0
;   BUF     10-word drum buffer (decade aligned not required)
;   WB      word-wrap buffer, BUFMAX words
; =====================================================================


; ---------------------------------------------------------------------
; PRINTS - print the string at text pointer TPTR
; ---------------------------------------------------------------------
PRINTS: ENTER LPRS
        LDB  TPTR           ; split the pointer: offset in decade
        AND  M1
        STB  OFF
        LDB  TPTR           ; decade = word address div 10
        SRB  1
        AND  M4
        STB  DEC
        LDB  TPTR           ; starting code position
        SRB  5
        AND  M1
        STB  POS
        CALL LOADDEC
        CALL LOADW
PSKIP:  DLD  POS            ; skip POS codes in the first word
        JI   1, PLOOP
        DDEC POS
        CALL NEXTC
        J    PSKIP
PLOOP:  CALL NEXTC          ; next code in CODE
        HLD  CODE
        HSUB KC0
        JI   3, PCHAR       ; below C0: an ordinary code
        STB  ABN            ; C0-F9: code - C0 is the abbreviation number
        LDB  CODE
        HSUB KFF
        JI   1, PDONE       ; FF: end of string
        LDB  CODE
        HSUB KFE
        JI   1, PFE
        LDB  CODE
        HSUB KFD
        JI   1, PFD
        CALL PRABB
        J    PLOOP
PFE:    CALL NEXTC          ; FE nn: abbreviation 40+nn
        DLD  CODE
        DADD K40
        STB  ABN
        CALL PRABB
        J    PLOOP
PFD:    CALL NEXTC          ; FD nn: abbreviation 140+nn
        DLD  CODE
        DADD K140
        STB  ABN
        CALL PRABB
        J    PLOOP
PCHAR:  CALL OUTC
        J    PLOOP
PDONE:  RET  LPRS

; ---------------------------------------------------------------------
; NEXTC - next code of the string into CODE
; CURW holds the rest of the current word, CNT the codes left in it
; ---------------------------------------------------------------------
NEXTC:  ENTER LNXC
        DLD  CNT
        JI   1, NXW         ; word used up
NXG:    LDB  CURW
        AND  M2
        STB  CODE
        LDB  CURW
        SRB  2
        STB  CURW
        DDEC CNT
LNXC:   WORD 000000000000   ; link (the routine falls into it)
NXW:    DINC OFF            ; next word, next decade after the tenth
        DLD  OFF
        DSUB K10
        JI   1, NXD
NXL:    CALL LOADW
        J    NXG
NXD:    CLR  OFF
        DINC DEC
        CALL LOADDEC
        J    NXL

; LOADW - CURW := BUF + OFF, six codes in it
LOADW:  ENTER LLW
        MOD  OFF
        LDB  BUF
        STB  CURW
        DLD  K6
        STB  CNT
LLW:    WORD 000000000000   ; link (the routine falls into it)

; LOADDEC - make sure decade DEC is in BUF
LOADDEC: ENTER LLD
        DLD  DEC
        DSUB LOADED
        JI   1, LDRET       ; already there
        LDB  DTEMPL         ; build 81 BUF / 01 dddd in DSLOT and obey it
        STB  DSLOT
        LDB  DEC
        OR   DSLOT
        LDB  DEC
        STB  LOADED
        J    DSLOT
LDRET:  RET  LLD
DSLOT:  WORD 000000000000   ; the drum transfer
        J    LDRET

; ---------------------------------------------------------------------
; PRABB - print abbreviation ABN (decimal) from the IAS
; ---------------------------------------------------------------------
PRABB:  ENTER LPAB
        MOD  ABN
        LDB  ABBASE
        STB  ABW
        DLD  K6
        STB  ABC
PAL:    LDB  ABW
        AND  M2
        STB  CODE
        HSUB KFF
        JI   1, PARET       ; end of the abbreviation
        LDB  ABW
        SRB  2
        STB  ABW
        CALL OUTC
        DDEC ABC
        JI   1, PARET       ; six codes: the word is used up
        J    PAL
PARET:  RET  LPAB

; ---------------------------------------------------------------------
; OUTC - send CODE through the word-wrap buffer
; ---------------------------------------------------------------------
OUTC:   ENTER LOUT
        HLD  CODE
        JI   1, ONL         ; 00 new line
        HSUB K20
        JI   1, OSP         ; 20 space
        LDB  CODE
        HSUB KB5
        JI   1, OSH         ; shift codes take no column
        LDB  CODE
        HSUB KBC
        JI   1, OSH
        DINC WLEN
OSH:    LDB  CODE
        MOD  WCNT
        STB  WB
        DINC WCNT
        DLD  WCNT
        DSUB KBUFMAX
        JI   1, OFULL
        RET  LOUT
OFULL:  CALL FLUSHW         ; a very long word: type it as it is
        RET  LOUT
OSP:    CALL FLUSHW
        DLD  K1
        STB  PEND           ; a space before the next word
        RET  LOUT
ONL:    CALL FLUSHW
        CALL NEWLINE
LOUT:   WORD 000000000000   ; link (the routine falls into it)

; NEWLINE - end the line
NEWLINE: ENTER LNL
        CLR  CODE
        CALL TYPEC
        CLR  COL
        CLR  PEND
LNL:    WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; FLUSHW - type the buffered word, starting a new line if it won't fit
; ---------------------------------------------------------------------
FLUSHW: ENTER LFL
        DLD  WCNT
        JI   1, FLRET       ; nothing waiting
        DLD  COL
        JI   1, FLNOBR      ; start of a line: never break
        DADD WLEN
        DADD PEND
        DSUB KW1            ; COL + space + word > WIDTH?
        JI   3, FLNOBR
        CALL NEWLINE
FLNOBR: DLD  PEND
        JI   1, FLWORD
        LDB  K20
        STB  CODE
        CALL TYPEC
        DINC COL
        CLR  PEND
FLWORD: CLR  FI
FLLOOP: DLD  FI
        DSUB WCNT
        JI   1, FLEND
        MOD  FI
        LDB  WB
        STB  CODE
        CALL TYPEC
        DINC FI
        J    FLLOOP
FLEND:  DLD  COL
        DADD WLEN
        STB  COL
        CLR  WCNT
        CLR  WLEN
FLRET:  RET  LFL

; ---------------------------------------------------------------------
; TYPEC - type CODE on the Flexowriter, skipping needless shifts
; ---------------------------------------------------------------------
TYPEC:  ENTER LTYP
        LDB  CODE
        HSUB KB5
        JI   1, TUP
        LDB  CODE
        HSUB KBC
        JI   1, TLO
TWAIT:  JI   67, TGO        ; wait for type out ready
        J    TWAIT
TGO:    LDB  CODE
        TYPE
LTYP:   WORD 000000000000   ; link (the routine falls into it)
TUP:    JI   69, TRET       ; already upper case
        J    TWAIT
TLO:    JI   69, TWAIT      ; upper case now: shift down
TRET:   RET  LTYP

; ---------------------------------------------------------------------
; Data
; ---------------------------------------------------------------------
TPTR:   WORD 000000000000   ; text pointer to print
COL:    DEC  0              ; columns used on this line
PEND:   DEC  0              ; 1 = a space is waiting
WCNT:   DEC  0              ; codes in the word buffer
WLEN:   DEC  0              ; printing columns in the word buffer
LOADED: DEC  9999           ; decade in BUF (none yet)
OFF:    DEC  0
DEC:    DEC  0
POS:    DEC  0
CNT:    DEC  0
CURW:   WORD 000000000000
CODE:   WORD 000000000000
ABN:    DEC  0
ABW:    WORD 000000000000
ABC:    DEC  0
FI:     DEC  0
LPRS:   WORD 000000000000   ; return links
LLD:    WORD 000000000000
LPAB:   WORD 000000000000
LFL:    WORD 000000000000
DTEMPL: DRUMRD BUF, 1, 0     ; 81 BUF / 01 0000: decade ORed in
K6:     DEC  6
K10:    DEC  10
K40:    DEC  40
K140:   DEC  140
KBUFMAX: DEC BUFMAX
KW1:    DEC  WIDTH+1
K20:    WORD 000000000020
KB5:    WORD 0000000000B5
KBC:    WORD 0000000000BC
KC0:    WORD 0000000000C0
KFD:    WORD 0000000000FD
KFE:    WORD 0000000000FE
KFF:    WORD 0000000000FF
