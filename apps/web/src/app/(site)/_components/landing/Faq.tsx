"use client";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@os-playground/ui/components/accordion";

import type { LandingContent } from "@/content/landing";

/** 첫 화면의 자주 묻는 질문. 펼치고 접는 일만 브라우저에서 돈다 */
export function Faq({ items }: { readonly items: LandingContent["faq"]["items"] })
{
    return (
        <Accordion className="landing-faq">
            {items.map((item) => (
                <AccordionItem key={item.question} value={item.question}>
                    <AccordionTrigger>{item.question}</AccordionTrigger>
                    <AccordionContent>
                        <p className="landing-faq-answer">{item.answer}</p>
                    </AccordionContent>
                </AccordionItem>
            ))}
        </Accordion>
    );
}
