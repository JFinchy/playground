"use client";

import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/lib/utils";

const Divy = React.forwardRef((props, ref) => {
  console.log(props)
  return (
    <div {...props} ref={ref}/>
  )
})

const Tabs = React.forwardRef<
React.ElementRef<typeof TabsPrimitive.Root>,
React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root>
>(({ className, ...props }, ref) => {
console.log(props);
return (
  <TabsPrimitive.Root asChild
     ref={ref}>
      <Divy {...props}/>
    </TabsPrimitive.Root>
);
});

TabsPrimitive.Root;

const Button = React.forwardRef((props, ref) => {
  console.log(props)
  return (
    <button {...props} ref={ref}/>
  )
})

const Blah = React.forwardRef((props, ref) => {
  console.log(props)
  return (
    <li {...props} ref={ref}/>
  )
})

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => {
  console.log(props);
  return (
    <TabsPrimitive.List asChild
      className={cn(
        "inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground",
        className
      )} ref={ref}>
        <Blah {...props}/>
      </TabsPrimitive.List>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => {
  console.log(props)
  return (
  <TabsPrimitive.Trigger asChild>
      <Button ref={ref} {...props}/>
    </TabsPrimitive.Trigger>
)});
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
