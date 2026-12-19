; =====================================================================
; loader.asm - Zork installation tape loader
;
; Block 1 of the Zork tape. The bootstrap reads it into IAS 1820 and jumps
; here. It reads every following block from deck 1 into LBUF and looks at
; the block's first word:
;   C00000 00aaaa   copy the rest of the block (to its end marker) into
;                   the IAS from address aaaa
;   80bbbb ccdddd   a drum transfer: obeyed as it stands, it writes the
;                   block (from LBUF+1) to the drum
;   anything else   obeyed as it stands: the last block's is a jump to 0010,
;                   which starts Zork
; It runs in the IAS the game uses for page frames, and LBUF is there too,
; so nothing it loads lands on it. Needs the Mill Switch on Hex.
; =====================================================================
LBUF    EQU  1600
        ORG  1820
LNEXT:  DBL  390021, LBUF       ; the next block from deck 1
LWAIT:  JI   72, LDECK          ; read unit ready...
        J    LWAIT
LDECK:  JI   81, LGOT           ; ...and the deck at rest
        J    LDECK
LGOT:   LDB  LBUF
        SRB  10
        HSUB KC0
        JI   1, LIAS
        LDB  LBUF               ; a drum transfer or the jump: obey it
        STB  LSLOT
        J    LSLOT
LIAS:   LDB  LBUF               ; copy into the IAS from aaaa
        AND  KLOW4
        STB  LDST
        DLD  KONE
        STB  LSRC
LCOPY:  MOD  LSRC
        LDB  LBUF
        STB  LWD
        HADD KONE               ; the end marker plus one is zero
        JI   1, LNEXT
        LDB  LWD
        MOD  LDST
        STB  0
        DINC LSRC
        DINC LDST
        J    LCOPY
LSLOT:  WORD 000000000000
        J    LNEXT
LWD:    WORD 000000000000
LDST:   DEC  0
LSRC:   DEC  0
KONE:   DEC  1
KC0:    WORD 0000000000C0
KLOW4:  WORD 00000000FFFF
LEND:
